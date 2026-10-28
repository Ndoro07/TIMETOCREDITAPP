# Phase 4 Librarian workspace

**Current session update (Milestone 2):** desktop-bridge-v1 Session Reports now shows read-only records/status summaries only when every linked request/service resolves consistently to the assigned Operators library. This supersedes the earlier missing-relationship unavailable state below for this exact stage. No meeting URLs, attendance counts or inferred outcomes are provided. All existing nested menus/permissions remain. See [PHASE7_MILESTONE2.md](PHASE7_MILESTONE2.md).

The display name is **Librarian**. The existing `Persons.role = 'Operator'`, `Operators(operator_id, person_id, library_id)`, `/dashboard/operator` and `/api/operator` remain unchanged internally. No tables, columns, role values or existing records are renamed, migrated or seeded.

## Navigation and supported actions

The workspace uses the same protected HTML template, CSS, header, book icons, table/form/dialog rendering and navigation component as Admin. Its sidebar contains:

- Dashboard (direct link)
- Services → Manage Services
- Service Requests → View Requests
- Sessions → Monitor Sessions
- Transactions → Process Transactions, View
- Reports → Library Reports
- Profile → View Profile

The former **Library Members** and **Volunteers** pages remain available from Dashboard quick access and count cards, though they are no longer separate sidebar groups. **Edit Profile** and **Change Password** remain available as actions on the Profile page. The internal role and library-scoped authorization are unchanged.

**Transactions:** View is a read-only, filterable table from the existing library-scoped Transactions query; Librarians cannot view another library's records. Process Transactions is a clearly marked placeholder for a future audited credit-processing workflow: it does not create, adjust or approve credits. No transaction mutation endpoint was added.

Groups expand/collapse independently. Active links and their parent groups are highlighted. A selection closes the sidebar; the header hamburger reopens/toggles it. Outside click and Escape close it. Logout remains in the header. `overflow-y: auto` is preserved with Firefox `scrollbar-width: none` and Chromium/WebKit scrollbar hiding; wheel, keyboard, touchpad and touch scrolling remain available. The sidebar starts below the shared header, uses dynamic viewport height, and prevents horizontal sidebar overflow.

| Page | Supported behavior |
| --- | --- |
| Dashboard | Actual local total/pending/approved/rejected service counts, Volunteer memberships, Library User memberships and recent services. Cards link to working views; status cards apply filters. |
| Manage Services | Search, status filter, pagination, details and confirmation dialogs for pending-service approval/rejection. Counts and rows refresh after decisions. No service creation/deletion, credit changes or ownership changes. |
| View Requests | Read-only search, status filter, pagination and details including requester, service, Volunteer, reason and recorded request status/date. Volunteers retain request decisions. |
| Library Members | Read-only search, pagination and details: membership number, name, username, email, phone, library and current time-credit balance. No account or membership mutations. |
| Monitor Sessions | Read-only monitoring when the schema has verified session-to-library relationships; otherwise explicitly unavailable. No inferred attendance or outcomes. |
| View Transactions | Filterable read-only time-credit history, with server-side library scoping and record details. |
| Process Transactions | Informational page only; credit processing is not implemented and no write endpoint is exposed. |
| Library Reports | Actual service-status totals (including approved/rejected), pending approvals, request statuses, Volunteers offering services and membership count; section filtering and protected CSV export. |
| Librarian Profile | Own profile view with Edit Profile and Change Password actions on that page. Role and library assignment remain protected. |
| Library Volunteers | Read-only registration list, search, pagination, details and offered-service counts via dashboard quick access or cards. |

Admin retains its own menus, CRUD, reports and library restrictions. Admin role captions, role choices and role-group CSV exports also display Librarian while submitting/preserving the original internal role value.

## Backend boundaries

Every API uses fresh authenticated session identity. `backend/database/identity.js` resolves the assigned library through `Operators` joined to `Libraries`; the browser never supplies authoritative library or person IDs. Wrong-role access returns 403. A forged `libraryId` is rejected. Missing/revoked/inconsistent assignments deny access.

Member queries join `Library_users → Libraryusers_libraries → Libraries` and `Persons`, with `m.library_id=@libraryId` inside the SQL source used for both lists and individual details. IDs are **membership row IDs (`llid`)**, not global person IDs. Number and credit balance are selected from that same `m` row. A multi-library person is returned with only the current library's registration; other-library numbers, balances and registrations are never bundled into details. Dashboard member counts reuse the exact same source and count real membership rows, including multiple rows if the existing database contains duplicate registrations. No synthetic balance or membership number is generated.

Services are scoped through `Services.vlid → Volunteers_libraries.library_id`. Requests are scoped through `Service_requests.service_id → Services.vlid → Volunteers_libraries.library_id`. Volunteer details use local `vlid`. All individual IDs retain the SQL library predicate and return 404 outside the library. Search, status, IDs and pagination are typed/parameterized; column/table choices come from fixed server code. No password hashes are selected into member/profile/report responses.

Approvals/rejections use the existing schema-guarded SERIALIZABLE write store and the same transaction-owned application lock as Admin. The transaction revalidates the actor's Persons/Operators/other-role records and library, locks the service/membership, and resolves **unique status names** (trimmed, case insensitive) from `Statuses`. Pending, Approved and Rejected IDs are never assumed. Missing/ambiguous required status records return 409 with no automatic database repair. Only pending services can change. The final parameterized UPDATE repeats both the assigned-library and expected-pending-status predicates and requires exactly one output row. A concurrent decision returns 409; failures roll back. Only `Services.status_id` changes: `Services.note`, history, requests and credit balances remain untouched.

All mutations require CSRF. Only service decisions and own-profile/password writes are exposed for Librarians; member, Volunteer, request, session, reference and credit mutation attempts return 405. The Librarian SQL capability cannot insert/delete records or generically update Services, Libraries or references. Own-profile validation, bcrypt password rules and session renewal are shared with Admin. A current password is required; session ID/CSRF rotate and other sessions are revoked on their next protected request. No password hash is returned to the browser.

## Session reporting: verified limitation and proposed change

The supplied actual SQL Server metadata was reviewed again for Phase 4. `Online_sessions` has these columns:

`session_id`, `session_date`, `start_time`, `end_time`, `platform`, `join_link`, `session_title`, `note`, `status_id`.

Its only verified FK is `status_id → Statuses.status_id`. There is no path to Services, Service_requests, Volunteers or Libraries, no Sessions_meetings table, and no session attendance relationship. Text in a title or note cannot establish library ownership. Session Reports therefore displays:

> Session reporting is unavailable until sessions can be linked to their library.

The endpoint inspects current **metadata only** before deciding availability and never queries `Online_sessions` application rows. Metadata failure also fails closed. An unexpected new relationship requires review before enabling reports. Detail requests return 409 while unavailable; another-library parameters return 403. The dashboard/reports never turn unavailable sessions or participation into a fake zero, invent a status, or infer Completed from a scheduled date. Search/status/date filters, session pagination and details cannot safely operate on session data yet and are not offered as nonfunctional controls.

**Smallest proposed ownership change — design only, not applied:** add a nullable `Online_sessions.service_id` with a trusted, enabled FK to `Services.service_id`, with `NO ACTION` deletion behavior. A service identifies the Volunteer membership and library through the existing `Services.vlid → Volunteers_libraries` relationship. Initially keep existing sessions unlinked. A separately approved, evidence-based mapping is needed before linking any historical rows; never infer matches by names, times or notes. New Volunteer scheduling would require an owned, approved service in a registered library. An index on the new FK can support reporting but is not required to establish ownership.

If the business model requires sessions per **request**, choose a reviewed `request_id → Service_requests.request_id` relationship instead; that gives a verified path through its service. Do not add both ambiguous ownership paths casually. Participation counts still need a separately approved session/request attendance relationship with uniqueness and recorded attendance semantics. A request or scheduled invitation alone does not prove attendance. Until that exists, participation must remain unavailable. Existing `note` can represent only recorded notes, not an inferred outcome.

After approval of any change, export metadata again, review ownership/cardinality and update the schema contract, scoped queries, actual status/date validation, tests and documentation together. The current write guard intentionally rejects schema drift. This PR includes **no DDL, migration or historical backfill**.

## Windows validation

Use README Windows Authentication setup, `git switch phase-4-operator`, `npm ci`, your existing ignored `.env`, and `npm start`. Do not create a Librarians table or change existing role values. The Node process's Windows account needs the intended SELECT permissions, full metadata visibility and transaction/application-lock permission. Explicit user-triggered approval/profile changes also need the corresponding existing table UPDATE permissions. The application does not grant permissions or repair records.

First verify `/test-db` returns `TIMETOCREDITDB`. Sign in with an existing valid Librarian username and bcrypt password; confirm the assigned library, member slice, counts and read-only reports against known local data. Test real T-SQL write behavior only on a **disposable restored copy** on a separate SQL Server instance configured as `TIMETOCREDITDB`, following the Phase 3 copy/permissions procedure. Validate pending approval/rejection, concurrent attempts, unavailable statuses and profile/password flows there, never against production records merely for testing.

```powershell
npm run check
npm test
npx playwright install chromium
npm run test:browser:librarian
npm run test:browser
npm run test:browser:writes
npm run test:browser:sidebar
```

All automated tests use isolated in-memory stores or a mocked SQL driver, real Express sessions/CSRF and bcrypt. Browser checks use Chromium at 1440×900, 1366×600, 390×640, 320×568 and 844×390, exercise every main/submenu, search, pagination, details, decisions, loading/duplicate-submit controls, CSV, profile/password flows and responsive navigation/scrolling. Existing Admin browser checks remain available. Screenshots are saved to a temporary directory printed by each script. Set `BROWSER_EXECUTABLE` to an installed compatible Chromium executable when needed.

These tests do not connect to the laptop, execute live T-SQL or modify any existing application records. Windows Authentication, native ODBC/msnodesqlv8 behavior, actual SQL permissions and real database integration still require local verification. Chrome/Edge share the verified Chromium engine; Firefox's standards-based scrollbar rule is included, but Firefox itself is not executed by these Chromium checks.
