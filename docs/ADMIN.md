# Phase 3 Admin workspace — read-only stage

The read-only Admin stage is implemented while actual SQL Server metadata is pending. Full Phase 3 is not complete: database writes must not be designed against unconfirmed identity columns, keys, foreign keys, uniqueness scopes, checks or triggers. There are no enabled write APIs or unfinished Add/Edit/Delete controls in this stage.

## Available functionality

| Area | Current functionality | Scope |
| --- | --- | --- |
| Dashboard | SQL-derived member, volunteer, operator, service and request counts; recent services | Assigned library |
| Users | Search, role filter, pagination, scoped list and details | Assigned library; no other Admin profiles |
| Library | Contact information, location and city | Assigned library only |
| Cities, Locations, Categories | Search, pagination and details | Global shared reference data, Admin only |
| Services | Search, status filter and details including volunteer, category and time credits | Via Services.vlid → Volunteers_libraries.library_id |
| Requests | Search, status filter and requester/service details | Via request → service → volunteer membership |
| Online sessions | Search, status filter, details and counts when actual foreign keys establish an unambiguous path to Services | Discovered from metadata, then scoped through volunteer membership |
| Credit balances | Search, role filter and membership balances | Assigned library memberships only |
| Transactions | Search, status filter and transaction details | Via transaction → request → service → volunteer membership |
| Reports | Members by role, services/requests/sessions by status, balances by member role, transaction credits by type; section filter and CSV export | Assigned library |
| My Profile | View the current Admin's own permitted personal details | Session-derived person ID |
| Navigation | Hamburger toggle, native expandable submenus, active-page highlighting, auto-close, outside click and Escape; search state preserved when toggling | Desktop and mobile |

There is no data fallback in the application. Fixtures are under `fixtures/` and imported only by tests/browser checks. Production pages use the real protected SQL-backed APIs. A database error produces a message and retry action, not invented records or counts.

Approved/pending counts recognize the existing status names Approved/Pending case-insensitively with surrounding spaces removed. If those names do not exist, the counts are unavailable rather than falsely zero; reports still group by actual status names. Counts of users, volunteers and operators use distinct role/person IDs. Balance reports summarize membership balances; transaction totals are grouped by type and do not claim to reconstruct an account ledger.

## Read-only SQL metadata export on Windows

From the project directory in PowerShell:

```powershell
git fetch origin
git switch phase-3-admin
git pull --ff-only
npm ci
# Keep your existing .env. Configure Windows Authentication as described in README.md.
npm run inspect-db -- --output schema-report.json
```

The command requires access to the existing `TIMETOCREDITDB` using the configured Windows account. It does not require SESSION_SECRET because it does not start the web server. It refuses to overwrite an existing output file; choose another `schema-report*.json` filename when exporting again. These reports are ignored by Git.

The export queries only SQL Server's `sys.*` metadata catalogs and DB_NAME/HAS_PERMS_BY_NAME. It does not query application rows, run migrations, grant permissions, execute trigger bodies, or execute INSERT, UPDATE, DELETE, ALTER, CREATE or DROP statements. It never exports connection configuration, environment variables, password values, password hashes or user records.

The JSON includes schema/table/column names, data types, sizes, nullability, identity/computed/default-presence flags, key/index columns and uniqueness/filter flags, foreign-key mappings and referential actions, check-constraint names/flags, trigger names/flags, the connected database name and a metadata-visibility flag. A column named `password` can appear as a column name; its values are never selected. No trigger bodies, check/default expressions or filtered-index expressions are exported because arbitrary SQL expressions could contain sensitive literals. These omissions are explicitly flagged in the report. Additional non-sensitive constraint details may need review before implementing writes.

Provide the generated structural JSON metadata to continue schema review. If `can_view_definition` is not 1, metadata visibility is incomplete and must be resolved with the database owner; the script never changes permissions. Empty metadata is not proof that tables or constraints do not exist.

## Session relationships

The supplied Online_sessions columns do not include service/request/library IDs. The application therefore inspects actual metadata rather than inventing `Sessions_meetings` columns. It groups real foreign keys, including composite mappings, and considers enabled, trusted paths between Online_sessions and Services through the allowed Online_sessions, Sessions_meetings, Service_requests and Services tables.

Exactly one visible path is required. Missing, disabled, untrusted or ambiguous relationships cause sessions to be reported as unavailable. An unavailable count is null, never zero. Metadata read failure does not disable the other dashboard counts. Session records are selected DISTINCT after joining the confirmed path to Services.vlid and the Admin's library. Shared sessions can appear if linked to this library, but meeting links, participant lists and unrelated service/request details are not exposed. Session scheduling remains a Volunteer responsibility.

## Security and current write policy

All `/api/admin/*` routes are behind fresh Phase 2 identity/membership resolution and an Admin role check. The library ID is derived from Itadmins via that identity. Explicit unregistered `libraryId` filters are denied. Individual scoped records are selected inside the same library predicate; other-library IDs return 404. Profile identity cannot be changed through browser parameters. Shared-reference reads are explicitly labeled global.

List queries use parameterized search, filters, IDs and pagination; resource names are selected from a fixed whitelist. Browser values cannot supply SQL identifiers. Reports/CSV use the same scoped repository. CSV cells neutralize spreadsheet formulas and escape quotes. Cache-Control: no-store applies throughout. Existing CSRF checks still run before any Admin mutation request; valid-CSRF mutation attempts currently return 405 and change nothing.

User details are read-only. In particular, shared Persons details cannot be overwritten by one library Admin. No broad global-person search or existing-member registration is exposed before a privacy-preserving identity-confirmation flow is implemented.

## Deferred until schema confirmation

- New-user transactions and existing-member registration.
- Concurrent MEM001–MEM999 membership-number allocation and confirmed uniqueness scope.
- Safe membership/Operator-assignment removal and historical-reference checks.
- User-detail edits with a shared-profile ownership policy.
- Assigned-library updates.
- Shared City/Location/Category create/update/delete with reference checks.
- Own-profile edits and current-password-verified password changes.
- Transaction rollback and concurrent-write integration tests for those operations.

No credit edits, credit transactions, service approvals, request decisions or session scheduling will be added to the Admin role. Those oversight areas remain read-only in the full module too.

## Tests and Windows validation

```powershell
npm run check
npm test
npm audit --omit=dev
# One-time install for the optional browser checks:
npx playwright install chromium
npm run test:browser
```

The Node tests use isolated fixtures and injected database adapters. They exercise authentication, scope enforcement, Admin lists/details/reports, CSV protection, input validation, write rejection and session-relationship discovery. SQL-text/parameter contract checks verify intended predicates and separation of values; they are not SQL Server syntax/execution tests. No test connects to or writes to the live database. Browser tests start a separate local Express instance with isolated fixtures; screenshots are written to a temporary directory. On a machine with system Chromium, BROWSER_EXECUTABLE can select that binary instead of downloading a browser.

On Windows, after exporting metadata, start the application with your existing .env and SESSION_SECRET. Verify `/test-db` reports TIMETOCREDITDB, log in with a valid existing Admin, and compare the read-only counts/tables/reports to the library's real records. Check that other-library record IDs and libraryId filters are denied, non-Admin accounts cannot access Admin APIs, and CSV contains only the assigned library's aggregates. Verify session availability against the exported relationships. There are no database-write integration tests or live-SQL validation results in the cloud.
