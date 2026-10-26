# Phase 6 Library User functionality

**Current session update (Milestone 2):** desktop-bridge-v1 Available Sessions/details/counts now require the user's own approved linked request, coherent whole-session service/library bindings and one current exact local membership. Join Session revalidates those checks plus status/time/URL before redirecting; clicking never records attendance. This supersedes the earlier Available Sessions limitation below; Joined Sessions and ledger history remain closed. See [PHASE7_MILESTONE2.md](PHASE7_MILESTONE2.md). Existing menus, requests and balances are unchanged.

Phase 6 starts from merged `main`, including Phase 5, on `phase-6-library-user`. It uses the existing `TIMETOCREDITDB` schema and reviewed structural contract in `backend/database/admin-schema.json`. No migrations, new tables, schema changes, seeds, account repairs or automated live database writes are included.

## Shared interface and complete navigation

All four roles now use the same protected workspace template, header/branding, navy/cream/muted-gold styles, book icons, navigation renderer, forms, tables, dialogs, notifications, loading/empty states and pagination. Library User pages are defined in `frontend/library-user.js`. The library-scope selector was extracted from Volunteer into `frontend/member-workspace.js` and is reused by both roles. Existing Admin/Librarian/Volunteer menus and permissions remain intact.

- Dashboard (direct link, no submenu)
- Services
  - Browse Services
  - My Service Requests
- Sessions
  - Available Sessions
  - My Joined Sessions
- Time Credits
  - My Credits
  - Transaction History
- My Profile
  - View Profile
  - Edit Profile
  - Change Password

All submenus are individually clickable and select their real page. Groups expand/collapse independently; active submenu and parent highlight. Selection closes the sidebar. Hamburger toggle/reopen, outside click and Escape are preserved. Logout remains in the header. The shared sidebar keeps `overflow-y: auto`, hidden Firefox/Chromium/WebKit scrollbars, wheel/touchpad/keyboard/touch scrolling, correct header positioning and horizontal overflow prevention.

The sidebar lists the user's registered libraries. A Library scope selector distinguishes All registered libraries from one selected library on dashboards and applicable lists. Choices come from the authenticated session's current database memberships. Scope changes reset pagination, retaining search/category/status filters. A successful request selects its verified library and refreshes My Service Requests automatically.

## Supported functionality

| Page | Behavior |
| --- | --- |
| Dashboard | Welcome using the actual first name, registered libraries, available Approved services, total/Pending/Approved own requests, separate membership balances and recent own requests. Working Browse Services/My Service Requests/My Credits shortcuts. Session count is Unavailable (`null`), never a fabricated zero. |
| Browse Services | Approved services in current registered libraries only. Name, description, category, Volunteer display name, library, time credits and status; search, category/library filters, pagination, details and Request Service. No private Volunteer contact details, membership balances or internal notes. |
| Request Service dialog | Fresh protected service lookup, read-only service/library information, required Request Reason (155-character limit), Submit/Cancel, validation, loading/repeat-submit protection and success/error notices. Server derives identity and membership; successful requests start Pending. |
| My Service Requests | Own requests with a current membership at the service library. ID, service, Volunteer, library, date, reason, status; search/status/library filters, pagination and details. Refresh or revisiting fetches fresh Volunteer responses. No approve/reject/edit/delete actions. Internal request notes and other users' requests are omitted. |
| Available Sessions | Professional unavailable state until sessions can be securely associated with the user's Approved request and library. No unrelated rows, meeting links or fake Join button. |
| My Joined Sessions | Separate unavailable state until actual joined/attendance events can be established. Approved requests do not count as attendance. |
| My Credits | Actual library-specific `Libraryusers_libraries` number/balance rows, search/library filters, pagination and details. Unknown values display a dash. Balances are separate and read-only; no implicit combined total. |
| Transaction History | Unavailable until exact membership-account ownership and debit/credit semantics are verified. No guessed request-based history or synthetic amounts. |
| My Profile | Own safe personal fields and current-password-verified password change, using shared validators/bcrypt/session renewal. Role, memberships, numbers, balances and other people's profiles cannot be changed. |

Shared service-category and location endpoints are read-only reference choices used by category filters and profile forms. The existing schema defines these references globally; they do not expose another library's services or people.

## Membership, approval and privacy rules

Protected `/dashboard/library-user` and `/api/library-user` use the existing `Library User` role. Identity is reloaded for every protected request through `Persons → Library_users → Libraryusers_libraries → Libraries`. Missing/inconsistent roles or no valid membership deny access. Client person IDs, `luid`, role, status IDs and library authority claims are never accepted.

Service library ownership follows `Services.vlid → Volunteers_libraries.library_id`. Browse/list/detail/count SQL requires a unique Approved status resolved from actual `Statuses` records, joins a real Volunteer/library, and uses `EXISTS` the authenticated person's same-library membership. IDs are parameterized and retain these predicates. Approval ID, current normalized Approved name and unique-name count are checked in service queries, so a status rename between resolution and selection cannot expose Pending/Rejected services. Duplicate legacy membership rows do not multiply service counts or listings.

Own-request queries bind `Library_users.person_id=@personId` and `r.luid=u.luid`, derive the service library through its Volunteer membership, and require a **current** same-library registration. Lists, counts, recent rows and details all reuse this source. Another person's request is forbidden even at the same library. Losing one membership hides its requests, service details and credits immediately on the next protected query while other valid memberships remain usable. Browser library selectors are membership-validated; forged/unregistered selectors return 403 and out-of-scope IDs return 404.

`Service_requests` records only `luid`, not the historical `llid`. Access therefore uses the authenticated person's current registration at the service's current library; it does not invent a historical membership snapshot. The app does not transfer memberships/services. No historical-account or ledger ownership is inferred from a request. If membership-lifecycle-specific history is needed, that requires an explicitly reviewed schema/access design. A user without a current registration is not granted historical access.

Credit queries bind the authenticated person through `Library_users` and select `Libraryusers_libraries.llid`, number, balance and library from the exact same row. Other accounts, including another member at the same library, cannot be read by guessing IDs. Duplicate legacy membership rows remain separate actual rows; new requests are blocked where one clear membership cannot be resolved. No number, balance or membership record is invented, combined, repaired or changed.

## Transactional request creation and duplicate policy

`POST /api/library-user/requests` accepts only `{ service_id, request_reason }`. Required reason text is trimmed, limited to 155 characters, and rejects control characters. IDs must be valid positive SQL integers. Submitted identity, status, library, date, note or credit fields are rejected. The service's library is displayed in the form but is derived again on the backend.

The existing schema-guarded SERIALIZABLE write store and transaction-owned application lock coordinate all roles. Inside the transaction, the service:

1. Rechecks the actor's unique Library User role and valid memberships.
2. Loads the actual service, Volunteer membership, valid Volunteer and service library.
3. Requires one valid requester membership at that library and verifies any selected-library constraint.
4. Resolves unique Approved and Pending status IDs from current Statuses; no IDs are hardcoded.
5. Rechecks that the service is Approved and applies the duplicate policy below.
6. Inserts fixed allowed columns, with session-derived `luid`, Pending status and a server-generated UTC ISO date `YYYY-MM-DD` that fits existing `request_date varchar(15)` and matches the date convention used by current service offerings.

The final INSERT repeats service approval, authenticated person, exact resolved membership, same-library/unique membership and no-active-duplicate predicates and requires one identity OUTPUT row. Failures roll back. The SQL adapter also validates the actual varchar encoding/byte limit before insertion. Only the specialized Library User capability may create requests; generic historical/request writes remain forbidden.

**Duplicate policy:** an existing Pending **or Approved** request for the same authenticated `luid` and `service_id` blocks a new request, even with a different reason. Concurrent submissions/retries produce one creation and a 409 conflict. If every prior request for that service is Rejected, resubmission is allowed with a newly resolved Pending status. Unknown/null/unreviewed prior status values, or missing/ambiguous required status names, require Admin/database-owner review rather than guessed semantics. No older rows are overwritten/deleted. Re-requesting a future Completed/Cancelled workflow needs a separately reviewed policy; no such semantics are assumed here.

The form disables Submit and ignores repeat submission events while pending. Server duplicate checks cover network retries or manipulated requests. A conflict provides a useful message directing the user to My Service Requests. Existing legacy duplicate active rows are preserved, not silently consolidated.

Submitting a request changes **no** balances, creates **no** Transactions and does not reserve a session or prove attendance. Approval/rejection remains with the owning Volunteer. Library Users cannot approve/reject their requests, create/edit/approve services, register themselves, alter references or write session/credit records. All mutations require CSRF and transaction-level authorization. Profile/password changes reuse the existing personal-field validation, bcrypt, rate limiting, session ID/CSRF renewal and older-session revocation.

## Session and attendance limitations

Verified `Online_sessions` has only `session_id`, `session_date`, `start_time`, `end_time`, `platform`, `join_link`, `session_title`, `note`, `status_id`. Its only FK targets Statuses. There is no trusted service/request/library ownership path and no participation relationship. The Library User endpoints inspect current **metadata only**, then fail closed without selecting Online_sessions application records. Metadata failure or an unexpected new relationship never enables joining automatically. No meeting link, fabricated status/outcome or attendance count is exposed.

The proposed Phase 5 integration remains a nullable trusted/enabled `Online_sessions.request_id → Service_requests.request_id` FK with NO ACTION deletion. A request supplies the service, Volunteer and library path and identifies its eligible requester. Existing sessions must stay unlinked unless a separately authorized evidence-based mapping is reviewed. Never infer ownership from titles, notes, platforms, dates or a text join link.

Joining would then require the authenticated request owner, current same-library membership and actual Approved request/service state before releasing a verified meeting link. Actual joined-session history still needs a separately reviewed participation table/model linking session, authenticated participant/request and a recorded join/attendance event, with uniqueness/audit and event semantics. A scheduled invitation, approved request or passing session date is not evidence of participation or completion.

These are design proposals only. Schema changes/backfills require explicit approval, a fresh metadata export and coordinated guard/query/test updates. No unsafe Save/Join controls or fictitious sessions are included while integration is absent.

## Transaction history limitation

Verified Transactions links `request_id`, `ttid`, `operator_id` and `status_id` to Service_requests, Transaction_types, Operators and Statuses. It has no exact Library User membership-account FK and no established signed debit/credit posting model. `Service_requests.luid` identifies a person-level requester, not which `Libraryusers_libraries.llid` account was posted. A service/request relationship alone cannot establish account ownership or amount direction, including for a multi-library member.

A separately reviewed ledger design must bind every posted entry to the exact membership account and define debit/credit signs, finality/statuses, audit and idempotency. Depending on the transfer model this may require explicit payer/recipient entries rather than simply attaching a request amount to a user. Do not infer type semantics, reclassify old transactions or backfill balances automatically. This phase never selects personal transaction rows, inserts transactions or settles credits.

## API summary

| `/api/library-user` | Scope / behavior |
| --- | --- |
| GET `/dashboard` | Current memberships or one validated library; real counts/balances/recent own requests |
| GET `/services`, `/services/:id` | Unique Approved status and same-library membership |
| POST `/requests` | Transactional owned Pending request with duplicate protection |
| GET `/requests`, `/requests/:id` | Own `luid` plus current registration at service library |
| GET `/credits`, `/credits/:id` | Exact owned `llid` balance row |
| GET `/sessions`, `/joined-sessions`, `/transactions` | Metadata-inspected unavailable states; no unlinked application records |
| GET `/categories`, `/locations` | Read-only shared reference choices |
| GET/PUT `/profile` | Own safe personal fields |
| POST `/profile/password` | Current password check and session renewal |

Lists validate `search`, `page`, `pageSize` and optional registered `libraryId`; services additionally accept `categoryId`, requests accept `status`. Unknown/inapplicable filters and invalid IDs return 400. Unsupported mutations return 405. Unavailable session/history details return 409 without confirming whether a row exists. Public service details and own-request details omit internal notes, passwords/hashes and other people's private information.

## Tests, audit and Windows verification

```powershell
git switch phase-6-library-user
npm ci
npm run check
npm test
npm audit --omit=dev --audit-level=high
npx playwright install chromium
npm run test:browser:library-user
npm run test:browser:volunteer
npm run test:browser:librarian
npm run test:browser
npm run test:browser:writes
npm run test:browser:sidebar
```

Tests use isolated stores, mocked SQL drivers, real Express sessions/CSRF and bcrypt, with no connection or automated writes to the real laptop database. They cover login, multiple libraries, Approved-only lists/details, search/category/pagination, exact account balance isolation, duplicate/concurrent requests and rollback, status resolution/drift predicates, membership revocation, other-user ID manipulation, Volunteer response visibility, safe sessions/participation/history, own profile/password renewal and prior-role regressions.

The Chromium script checks 1440×900, 1366×600, 390×640, 320×568 and 844×390. It exercises every menu/submenu, header logout, active highlighting, hamburger/outside/Escape and hidden-scrollbar wheel/keyboard/touch behavior; service category/library search/pagination/details; validated request Submit/Cancel and repeat-submit controls; duplicate errors; refreshed Volunteer approval; request status filters/details; separate/unknown credits; unavailable sessions/history; profile/password and responsive layout. Screenshots go to the temporary directory printed by each script. `BROWSER_EXECUTABLE` can select installed Chromium. Firefox scrollbar CSS is included; these execution checks use Chromium, not Firefox itself.

For actual use, preserve the ignored `.env` and follow README Windows Authentication setup. `/test-db` must report TIMETOCREDITDB. Use an existing Library User with a valid bcrypt credential, unique consistent role and current library membership. The Windows account running Node needs appropriate reads, approved request/profile writes, full metadata visibility and transaction/application-lock access. The application grants no permissions and changes no schema.

Cloud checks cannot verify Windows Authentication, native msnodesqlv8/ODBC, actual SQL permissions or execute live T-SQL against the laptop. Perform actual write integration checks only on a disposable restored TIMETOCREDITDB copy on a separate SQL Server instance, following the existing Phase 3 procedure. Never alter production records simply for testing.


The fresh production audit reports **two inherited high-severity findings**, `@azure/identity` and `@azure/msal-node`, through the SQL package's tedious dependency chain for [GHSA-xcx6-jx8p-x3h5](https://github.com/advisories/GHSA-xcx6-jx8p-x3h5). MSAL 6.0.1 is affected; the patched MSAL 7.1.0+ major is outside the current Azure Identity 4.14.0 dependency range (`^6.0.0`). Npm marks a fix available, but its actual dry run proposes zero dependency updates, so no compatible automatic remediation was demonstrated. Earlier Phase 5 audit output listed four findings; the current report lists two. No untested major override, dependency version or lockfile change is included. The application uses native Windows Authentication rather than Azure OAuth; the inherited audit finding still requires upstream review before deployment.
