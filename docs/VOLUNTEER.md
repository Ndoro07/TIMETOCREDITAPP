# Phase 5 Volunteer functionality

**Current session update (Milestone 2):** desktop-bridge-v1 provides read-only My Sessions/details and a Timeslots-based multiple-approved-request scheduling-plan validator. The form explicitly validates without saving/reserving; creation stays disabled pending the database protections proposed in [PHASE7_MILESTONE2.md](PHASE7_MILESTONE2.md). This supersedes the earlier unavailable session pages below only for this exact schema stage. No attendance/credits or other role functionality changes.

Phase 5 starts from merged `main` (including Phase 4) on `phase-5-volunteer`. It adds protected Volunteer functionality without migrations, seeds, new tables, invented relationships or automatic repairs. The reviewed structural contract remains `backend/database/admin-schema.json`, based on the actual supplied `TIMETOCREDITDB` metadata. Existing Admin and Librarian permissions and role mapping remain intact; `Operator`/`Operators` are still internal and the interface displays Librarian.

## Shared interface and navigation

Volunteer pages use the existing protected workspace HTML, navy/cream/muted-gold theme, book icons, header, navigation renderer, forms, tables, dialogs, notifications, loading/empty states and pagination. `frontend/volunteer.js` defines Volunteer pages using those shared components, rather than a separate application design.

- Dashboard (direct link)
- Services
  - Offer Service
  - Manage My Services
- Service Requests
  - Manage Requests
- Sessions
  - Schedule Session
  - Manage My Sessions
- Time Credits
  - My Credits
  - Transaction History
- My Profile
  - View Profile
  - Edit Profile
  - Change Password

Every submenu opens its own page. Groups independently expand/collapse; the selected submenu and parent highlight. Selection closes the sidebar, the hamburger reopens/toggles it, and outside click/Escape close it. Logout stays in the header. The same `overflow-y: auto`, Firefox `scrollbar-width: none`, Chromium/WebKit scrollbar rule, header positioning and horizontal overflow prevention are retained, with wheel/touchpad/keyboard/touch scrolling available.

The sidebar lists all registered library names. Dashboard, services, requests, credits and integration-status pages offer a **Library scope** selector populated from current session-resolved memberships. It explicitly distinguishes All registered libraries from a selected library. Changing scope resets list pagination while retaining search/status criteria. Offer Service has a separate required registered-library dropdown; a successful offering selects that library and refreshes Manage My Services so the new record is visible.

## Implemented behavior

| Page | Behavior |
| --- | --- |
| Dashboard | Welcome using the actual first name, registered libraries, owned total/Pending/Approved/Rejected services, requests received, pending requests, separate membership balances, recent services and working Offer Service/Manage My Services/Manage Requests shortcuts. Library filters affect owned statistics, recent activity and balances. |
| Offer Service | Registered library, required name/description/category/positive integer time credits and optional note. Resolves the correct membership and a unique existing Pending status. Inserts only an owned offering, then refreshes the list and displays confirmation. |
| Manage My Services | Search, status/library filters, pagination and individual details for only the current Volunteer's services. All statuses are visible. Existing offerings are read-only: edits/deletion cannot silently bypass Librarian approval or damage request history. |
| Manage Requests | Search, status/library filters, pagination and details for requests to the current Volunteer's services with a valid same-library requester membership. Eligible Pending requests have confirmed Approve/Reject actions. Counts and rows refresh after success. |
| Schedule Session | Designed integration-status page explaining the missing request ownership link. No unsafe scheduling form or Save button. |
| Manage My Sessions | Same safe unavailable state; no unlinked session titles, notes, links, statuses or invented outcomes are read/displayed. |
| My Credits | Actual `Volunteers_libraries.credit_balance` for each owned registration, with its library and membership number. Library filter, search, pagination and details. Membership balances stay separate; no ambiguous combined total. Missing balances display a dash, not a fabricated zero. |
| Transaction History | Clear unavailable state because the verified transaction schema does not establish a Volunteer membership ledger account; no guessed transaction history or synthetic amounts. |
| My Profile | Own safe personal fields and password forms reuse the existing validators, bcrypt, transaction guards and session rotation. Role, registrations, membership numbers and balances cannot be edited. |

Services use the actual limits: name 100, description 300, note 150 characters, and SQL `int` positive credits (1–2147483647). Category/library IDs must be positive SQL integers and refer to valid existing records. Required text is trimmed and rejects control characters. The SQL adapter also checks each string against its actual varchar encoding and byte limit. `Services.created_at` is only `varchar(15)`, so new offerings store a server-generated UTC ISO date `YYYY-MM-DD` (10 characters); existing dates are not rewritten. Date sorting uses `TRY_CONVERT` safely for existing values.

The form disables Save while pending and ignores repeat submit events. A serialized duplicate check additionally rejects a service with the identical name, description, category, time credits and optional note in the same owned membership, regardless of its status/date. A retry returns 409 and directs the user to the existing offering; no second row is inserted. This policy prevents accidental repeated offerings without a new idempotency table. Different legitimate offerings can use distinct content. The app neither merges nor removes pre-existing duplicate rows.

## Ownership and library authorization

`/dashboard/volunteer` and `/api/volunteer` require the existing Volunteer role. Every protected request reloads the current identity and valid library registrations. The server gets person/Volunteer identity from the authenticated session through `Persons → Volunteers`, never a client person ID or Volunteer ID. Browser library selectors are validated against current `Volunteers_libraries → Libraries` memberships.

SQL list, detail, count and recent-activity sources always include `v.person_id=@personId` and the optional validated library predicate. Services are owned through `Services.vlid → Volunteers_libraries.volunteer_id → Volunteers.person_id`, joined to a real library. Credit IDs are local membership `vlid`; number/balance/library come from the exact same row. Another Volunteer at the same library still cannot access these records. Other-library selectors return 403, and records outside ownership or the selected scope return 404.

Requests follow `Service_requests.service_id → Services.vlid → Volunteers_libraries`. Lists/details/counts additionally require a real Library User/Persons role and `EXISTS` a requester membership at that service's library. A mismatched requester registration is omitted instead of leaking unrelated personal information. Legacy duplicate requester memberships do not duplicate list/count rows; they make decisions ineligible until reviewed. Only requester display name and request data needed for this workflow are exposed, not credentials or an unrestricted user directory.

Writes use the existing schema-guarded SERIALIZABLE store and the same transaction-owned application lock as Admin/Librarian. Inside the transaction the service rechecks the actor's unique role assignment, valid memberships, selected library, target ownership and referenced records. Pending/Approved/Rejected IDs are resolved from unique trimmed, case-insensitive names in `Statuses`; missing or ambiguous required statuses return 409 without creating/repairing data.

Offering resolves exactly one valid membership for the chosen library; ambiguous duplicate registrations block new offerings there. The final fixed-column INSERT selects that membership through the authenticated person. Requests recheck ownership, exactly one valid requester membership at the service library, Approved service status and Pending request status. The final atomic UPDATE repeats owner, library, requester membership and expected status predicates, requiring exactly one output row. Concurrent/repeated decisions conflict and roll back. Only `Service_requests.status_id` changes: notes, Services, Transactions and both membership balances are preserved.

Librarians retain only service decisions; they cannot call Volunteer request-decision APIs. Volunteers cannot approve their services, mutate existing services, register themselves, edit other accounts, edit library/reference data, transfer credits, insert Transactions or write unlinked sessions. All writes require CSRF and strict allowed fields. Unexpected authority fields such as `person_id`, `volunteer_id`, `vlid`, `status_id`, role or balance are rejected. The Volunteer SQL capability permits only the specialized offering/request operations and safe personal updates; generic inserts/deletes and historical/credit writes are blocked.

## Session integration limitation and proposed relationship

The verified `Online_sessions` columns remain `session_id`, `session_date`, `start_time`, `end_time`, `platform`, `join_link`, `session_title`, `note`, `status_id`. Its only FK targets Statuses. It has no path to Services, Service_requests, Volunteers or Libraries. Titles/notes/dates cannot prove ownership. Both Volunteer session pages inspect live **schema metadata only** and return an unavailable state; metadata failure also fails closed. Even an unexpected newly added relationship requires review before this code enables scheduling. No `Online_sessions` application rows are selected, created, edited or deleted.

For this requested workflow, the smallest appropriate ownership proposal is a nullable **`Online_sessions.request_id` FK to `Service_requests.request_id`**, trusted/enabled with NO ACTION deletion. Each session then belongs to a request whose service identifies the Volunteer membership and library. Multiple sessions per approved request can remain possible. A direct service link alone would not prove which approved requester was scheduled; request ownership is the better fit here.

This is a proposal, not an applied migration. Keep existing sessions unlinked until a separately authorized evidence-based mapping is reviewed; never infer old ownership from text or dates. A new FK/index and any backfill require explicit approval, a fresh metadata export and coordinated schema-contract/query/test updates. Schema drift currently blocks writes deliberately.

After that integration is approved, scheduling must transactionally verify the owned service/request, both Approved states and the requester's same-library membership. Validate an actual date, start time **10:00–18:00 inclusive**, end strictly later than start, platform, maximum column lengths and an allowed HTTP(S) meeting URL server-side; the UI must hide/disable invalid end-time choices. Use an agreed library timezone. Resolve real status IDs and display only recorded statuses/notes/outcomes; never infer Completed from elapsed time. Attendance/participant counts still need a separately approved, securely linked recorded-attendance model. No inactive Save controls or fake session records are shipped while integration is missing.

## Transaction-history and settlement limitation

Verified `Transactions` contains `transaction_id`, `request_id`, `credit_amount`, `transaction_date`, `ttid`, `operator_id`, `status_id`, with FKs to Service_requests, Transaction_types, Operators and Statuses. It has no explicit membership/account FK. Its relationship to a request proves service context, but does **not** prove that the recorded amount is a debit/credit to that service owner's Volunteer balance. Transaction type names alone do not establish the missing accounting semantics. Therefore no Transactions application rows are queried for personal history and no amounts are invented.

Before enabling an accurate history, separately review an explicit membership-account binding for each ledger entry, signed debit/credit semantics, status/finality rules and audit/idempotency rules. A nullable Volunteer membership FK to `Volunteers_libraries.vlid` may be part of a minimal personal-entry design, but a transfer model may instead need two linked ledger entries for the payer and recipient. Adding one FK without reviewing direction and posting semantics is insufficient for settlement. Preserve original records; do not silently classify or backfill them. Approval of a request changes no balances and creates no transaction. Settlement remains a separate reviewed workflow.

## API summary

| Method / `/api/volunteer` path | Scope / behavior |
| --- | --- |
| GET `/dashboard` | Current person, all owned memberships or validated `libraryId` |
| GET `/services`, `/services/:id` | Owned services only |
| POST `/services` | Valid registered-library offering, Pending |
| GET `/requests`, `/requests/:id` | Owned service and same-library requester |
| POST `/requests/:id/approve`, `/requests/:id/reject` | Transactional eligible Pending request decision |
| GET `/credits`, `/credits/:id` | Exact owned membership balance |
| GET `/sessions`, `/session-scheduling`, `/transactions` | Metadata-inspected unavailable state; no unsafe application records |
| GET `/categories`, `/locations` | Read-only shared choices needed by offering/profile forms |
| GET/PUT `/profile` | Current person's safe personal information |
| POST `/profile/password` | Current password verification and renewed session |

Lists support validated `search`, `page`, `pageSize`, optional registered `libraryId`, and status filters for applicable resources. Unknown list filters/invalid IDs are rejected. Unsupported mutation methods return 405; unavailable session/history details return 409 without confirming any row exists.

Password rules and rate limits match Admin/Librarian. A password change rotates the cookie/CSRF token and invalidates older sessions on their next protected request via the existing HMAC credential check. No hashes reach the browser. Session/SQL renewal limitations and production session-store requirements remain those documented for earlier phases.

## Testing and Windows verification

```powershell
git switch phase-5-volunteer
npm ci
npm run check
npm test
npx playwright install chromium
npm run test:browser:volunteer
npm run test:browser:librarian
npm run test:browser
npm run test:browser:writes
npm run test:browser:sidebar
```

Tests use isolated in-memory stores, a mocked SQL driver, real Express sessions/CSRF and bcrypt; none connects to or changes the real SQL Server database. They cover multi-library ownership (including other Volunteers at the same library), input/status resolution, exact-duplicate/concurrent offerings, request eligibility/membership mismatches/concurrency/rollback, no credit side effects, safe unavailable sessions/transactions, profile/password rotation and prior-role regressions. SQL tests inspect parameterized ownership/status predicates, fixed columns, metadata/encoding guards and rollback behavior.

The Volunteer Chromium script checks 1440×900, 1366×600, 390×640, 320×568 and 844×390. It exercises every main/submenu, selection highlighting, header logout, hidden-scrollbar wheel/keyboard/touch navigation, multi-library scopes, offering validation/submission/duplicate-submit controls, service/request search/status/pagination/details, confirmed request decisions/count refresh, separate balances, both session pages, history, profile/password and logout. Screenshots are saved in the temporary directory printed by the script. `BROWSER_EXECUTABLE` can select an installed Chromium executable. Chrome/Edge share that engine; Firefox scrollbar CSS is included but these scripts do not execute Firefox itself.

For actual use, follow README Windows Authentication setup and preserve the ignored `.env`; do not rename existing role tables. `/test-db` must return TIMETOCREDITDB, and an existing Volunteer must have a valid bcrypt credential, unique consistent role record and valid membership. The Node process's Windows account needs the intended SELECT/INSERT/UPDATE, full schema metadata and transaction/application-lock permissions. No permissions are granted automatically.

The cloud cannot verify the laptop's Windows Authentication, native msnodesqlv8/ODBC behavior, SQL permissions or live T-SQL execution. Perform real write integration checks only on a disposable restored TIMETOCREDITDB copy on a separate SQL Server instance, as documented for Phase 3. Never change production records merely to make a test pass. No live records were modified during automated development/testing.


The dependency audit reports **four inherited high-severity findings** in `mssql → tedious → @azure/identity → @azure/msal-node` for [GHSA-xcx6-jx8p-x3h5](https://github.com/advisories/GHSA-xcx6-jx8p-x3h5). MSAL 6.0.1 is affected; MSAL 7.1.0+ is patched, but the installed Azure Identity release requires MSAL 6 and npm reports no compatible automatic fix. The application configures the native Windows Authentication driver, not Azure OAuth. No dependency major override or lockfile change is included. This audit limitation is reported separately from the passing functional tests and requires upstream dependency review before deployment.
