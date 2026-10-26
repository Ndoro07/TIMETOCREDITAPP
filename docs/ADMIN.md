# Phase 3 Admin module

**Current session update (Milestone 2):** on desktop-bridge-v1, Online Sessions and status summaries use verified whole-session request/service/library bindings. This supersedes this historical Phase 3 document's unavailable-session descriptions. Oversight remains read-only, without meeting URLs, inferred completion or attendance. All CRUD policies and menus below remain intact. See [PHASE7_MILESTONE2.md](PHASE7_MILESTONE2.md).

The supported Admin CRUD module uses the verified TIMETOCREDITDB metadata supplied from the Windows laptop. The application does not create tables, views, indexes, constraints or databases, migrate records, repair existing data or rewrite existing passwords automatically. Tests use isolated fixtures and fake SQL adapters, never the laptop database.

## Implemented functionality

| Area | Functionality and scope |
| --- | --- |
| Dashboard | SQL-derived library counts and recent services, with working quick actions |
| Users | Scoped list/detail/search/role filter/pagination; add Library User, Volunteer or Operator; edit an exclusively local profile; remove safe memberships/assignments |
| Existing members | Register a known Volunteer/Library User at the assigned library using exact username, confirmed email and role; no global-person directory |
| Library | View/edit only the Admin's assigned library's name, contact number, email, street and location |
| Cities | Global Admin-only create/view/search/edit/delete, blocking deletion when Locations reference the City |
| Locations | Global Admin-only create/view/search/edit/delete, valid existing City required; deletion blocked by Persons/Libraries references |
| Categories | Global Admin-only create/view/search/edit/delete; deletion blocked by Services references |
| Services/Requests | Library-scoped, searchable, filterable, paginated read-only oversight and details |
| Credit balances/Transactions | Library-scoped read-only balances/history; no manual credit adjustment or transaction creation |
| Reports | Scoped member, service/request status, balance and transaction summaries; section filter and spreadsheet-safe CSV export |
| Profile | View/edit own permitted personal details; current-password-verified password change |
| Navigation | Desktop/mobile hamburger, submenus, active-page highlighting, auto-close after selection, outside click/Escape; forms retain values when toggling navigation |

View and Manage reference pages share components: View provides inspection, Manage adds working write actions. Forms have labels, Save/Cancel, loading/error/success states and duplicate-submit protection. Removal uses confirmation dialogs. Successful writes refresh the current table/details and session-derived library/profile identity; dashboard/report data is reloaded on navigation. No fake application records or counts are used as fallbacks.

## Verified schema and remaining constraints

The reviewed structural contract is in `backend/database/admin-schema.json`; it contains metadata only, not application rows or password values. It confirms:

- All primary keys are int IDENTITY. Inserts omit IDs and retrieve them with OUTPUT INSERTED.
- Existing foreign keys are enabled/trusted and use NO_ACTION. There are no check constraints or triggers in the supplied report.
- Only primary-key uniqueness exists. Usernames, membership pairs/numbers and reference names have no database unique constraints.
- Most non-key columns permit NULL. The app deliberately requires meaningful identity/contact/location inputs for new accounts and edits instead of silently creating incomplete data.
- Text is varchar with fixed lengths. The SQL adapter checks target-column collation/code-page round trips and byte length before storing strings; unsupported characters are rejected rather than replaced/truncated. Library contact numbers are limited to 10 characters, email to 50 and street to 50. Person phone allows 15; category name 155 and description 1050.

Before each write transaction, a metadata guard checks database identity, full metadata visibility, column definitions, primary keys, foreign keys, and enabled checks/triggers against the reviewed contract. Structural drift or missing metadata access blocks writes with HTTP 503. No automatic schema correction is performed.

### Online sessions cannot be associated safely

The actual report contains no Sessions_meetings table. Online_sessions has only a Statuses foreign key and no relationship to Services or Service_requests. The application cannot safely attribute sessions to a library. Session views and report/count fields therefore say unavailable (null counts, never fake zero). It does not expose every library's sessions or invent a link. Session oversight can only become available after a separately authorized schema design/change supplies a trustworthy relationship; Phase 3 does not make such a change.

## Transactions, concurrency and uniqueness

Admin writes run in SQL Server SERIALIZABLE transactions and obtain the transaction-owned `TIMETOCREDITAPP:admin-writes` application lock. Reads used for authority, duplicate detection, allocation and dependency checks use UPDLOCK/HOLDLOCK. Admin role consistency and the assigned library are rechecked inside the same transaction as the change. Related person, role and membership inserts commit together; errors roll back.

Membership numbers are allocated globally across both membership tables as MEM001 through MEM999. Allocation trims/case-normalizes existing numbers when checking collisions, starts new balances at zero and reports HTTP 409 when all 999 numbers are occupied. Removed numbers can be reused only after their safe membership deletion; global person records remain. Existing duplicate/bad numbers are preserved, not repaired. Membership pairs, usernames and City/Category names are also checked under these locks; Location names are unique per City in application-managed writes.

These protections coordinate this application's writes, including multiple server processes using the same lock. The existing database still has no corresponding unique constraints: direct SQL clients or other applications can later introduce duplicates. Login rejects ambiguous usernames, and writes fail safely on conflicting or inconsistent existing data. Adding database constraints would be a separate schema task and is not performed here. Lock contention/deadlocks return retryable errors rather than partial data.

## User and membership policies

- New users are limited to Library User, Volunteer and Operator. Admin account creation/reassignment is not exposed.
- New passwords require at least 12 characters, a letter and a digit, at most 72 UTF-8 bytes, and matching confirmation. New hashes use bcrypt cost 12.
- Existing-member registration uses exact username, email and role plus explicit identity confirmation; it requires an unambiguous username and consistent role record. It creates only the missing local membership and preserves the person's existing profile, password, registrations and balances. No unrelated account details are returned by a broad search. Registration attempts are rate limited.
- Ordinary user edits cannot change role, password, person ID, assigned library or membership credits. Only a non-Admin account exclusively assigned/registered at this library can have global Persons fields edited. Shared profiles return HTTP 409; their owner needs a separately authorized personal-profile process. Volunteer/Library User self-profile editing is outside this phase.
- Removing a Volunteer/Library User deletes only this library's membership. A balance must be exactly zero; null/unknown and nonzero balances block removal. Services referencing a volunteer membership block deletion. Local or unresolvable Service_requests block Library User membership removal. Other-library history is preserved.
- Operator removal deletes only the local Operators assignment and is blocked by any historical Transactions reference. The global Persons record remains. An Operator removed this way cannot log in without a valid role assignment; automatic account conversion or reassignment is not supported.
- Removing the last safe membership leaves the global person/role records intact; subsequent login is denied until valid membership is restored. Existing-member registration can restore a Volunteer/Library User membership using the normal confirmation flow.
- No global Persons deletion, cascading history deletion, library deletion/reassignment, or another Admin's profile editing is exposed.

## Password changes and sessions

Only the current Admin can change their password, with the current password verified and new/confirmation values validated. The current session ID and CSRF token rotate after success. Sessions hold only person ID, CSRF token, cookie metadata and an HMAC credential fingerprint; no password or password hash is stored in a session or returned to the browser.

Protected requests compare the fingerprint against the freshly loaded database credential. Old sessions, including other devices, must log in on their next protected request after a password change. Already-running requests are not retroactively canceled. If the database password commits but session renewal fails, the response explicitly instructs login using the new password. Session-store and SQL commits are not a distributed transaction.

Sessions and rate limits remain in memory for local development. Restart loses sessions. A shared production session store, distributed rate limiting and HTTPS are deployment work; the app does not create SQL session tables. Credential fingerprinting also invalidates older pre-upgrade sessions safely. See docs/AUTHORIZATION.md for middleware rules.

## APIs

All routes are under `/api/admin`, require fresh identity and Admin role, and reject cross-library selectors. Mutations additionally require X-CSRF-Token.

| Method | Path | Behavior |
| --- | --- | --- |
| POST | /users | Create person, role and local membership/assignment atomically |
| POST | /users/register | Register a known existing Volunteer/Library User |
| PUT / DELETE | /users/:personId | Update permitted personal details / remove local membership safely |
| GET / PUT | /library | Read/update assigned library only |
| GET / PUT | /profile | Read/update authenticated Admin only |
| POST | /profile/password | Verify current password, change password and renew session |
| GET / POST | /cities, /locations, /categories | List/create shared references |
| GET / PUT / DELETE | /cities/:id, /locations/:id, /categories/:id | Detail/update/safe delete |
| GET | /dashboard, /services, /requests, /sessions, /balances, /transactions, /reports, /reports.csv | Preserved scoped oversight/reporting |

List/detail APIs retain library predicates; shared references are explicitly global. Browser-supplied IDs do not establish authority. Identifiers come from a fixed schema contract; values are parameterized. Unexpected writable fields are rejected. Unsupported Admin workflow writes return 405. Validation errors return 400, unavailable/out-of-scope records 404, dependency/uniqueness/shared-profile conflicts 409, and schema/access/backend failures safe 503 responses.

## Exact Windows setup and safe validation

```powershell
git fetch origin
git switch phase-3-admin
git pull --ff-only
npm ci
# Preserve your configured .env; generate SESSION_SECRET only if not already configured.
npm run check
npm test
npm audit --omit=dev
# Browser checks run against isolated in-memory fixtures, never SQL Server:
npx playwright install chromium
npm run test:browser
npm run test:browser:writes
```

Keep the existing Windows Authentication configuration in .env: DB_SERVER=LAPTOP-PK6NTIG6, DB_INSTANCE=SQLEXPRESS, DB_NAME=TIMETOCREDITDB and the installed Microsoft ODBC driver. The Windows process account needs the intended SELECT/INSERT/UPDATE/DELETE access, full VIEW DEFINITION visibility and permission to use sp_getapplock. The app never grants permissions. All database values remain local; do not paste credentials into chat or source control.

Run `npm start`, verify `/test-db` reports TIMETOCREDITDB, and inspect library-scoped pages with an existing valid Admin. Compare real counts and library membership data without changing records. Verify another library's IDs/selectors and non-Admin accounts are denied. The schema metadata report confirmed structure, not successful live SQL write execution.

To validate actual SQL writes safely before using them with important data, use a separate SQL Server instance containing a restored disposable copy named TIMETOCREDITDB and point .env to that instance. The schema guard intentionally expects that database name. No automated script creates this copy or modifies the original database. Exercise explicit Add/Edit/Remove actions in the copy, including dependencies, duplicate usernames/memberships, rollback failures and password/session renewal. Use the laptop database only for the user's intended manual changes after review.

Tests include real Express sessions, bcrypt, authorization policies and transaction behavior with isolated models; SQL adapter tests use a fake driver to verify parameterization, identity retrieval, lock/commit/rollback orchestration, schema drift and varchar encoding rejection. They do not execute T-SQL on a live SQL Server. Browser checks exercise all forms, validation, cancel/confirmation, duplicate-submit protection, automatic refresh, global CRUD, profile/password edits and navigation at desktop/mobile sizes. No automated development/test command connects to or changes the laptop database.

The read-only `npm run inspect-db -- --output schema-report.json` command remains available. It exports structural catalogs without application rows or password values, omits SQL definition bodies/literals, refuses to overwrite existing files, and ignores schema-report*.json in Git.

## Services navigation and scrollbar behavior

Services sits between Service Categories and Online Sessions and provides View Services and View Service Requests. Both are read-only. Services display description and creation date alongside the category, Volunteer, credits and status. Requests display reason/date/status and retrieve the associated Volunteer by service ID through the existing protected service-detail API when available. No unscoped lookup or new backend endpoint is used. Search, status filters, pagination and detail dialogs remain available. Logout is in the header only; the other existing menu groups are preserved.

The navy sidebar keeps overflow-y: auto but hides its scrollbar with scrollbar-width: none (Firefox/modern browsers), the WebKit scrollbar pseudo-element (Chrome/Edge), and the legacy Microsoft fallback. It stays scrollable by wheel/touchpad, keyboard and touch, has no horizontal overflow, and shares the header-height variable with the backdrop. All menus remain reachable. Local SVG book motifs and navy/cream/gold styles require no external image service.

Run `npm run test:browser:sidebar` after installing the Playwright Chromium browser, or set BROWSER_EXECUTABLE to an installed Chromium executable. The suite checks desktop, laptop, small/mobile and landscape sizes, actual wheel/keyboard/touch scrolling with no scrollbar gutter, navigation dismissal/reopening, Services/Requests fields/search/status/pagination/details and cross-library API rejection. It uses isolated fixtures and does not connect to SQL Server. Chromium checks do not constitute a native Firefox/Edge browser run.
