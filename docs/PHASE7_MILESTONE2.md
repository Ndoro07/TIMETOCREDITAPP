# Phase 7 Milestone 2: safe session views and scheduling preparation

Prepared 26 October 2026 (Africa/Johannesburg). Branch `phase-7-milestone-2` starts from `main` at `27ca1ae` (merged PR #10). The user authorized scheduling only if the existing schema can safely support it, and explicitly authorized read-only/UI work plus a separate schema proposal if it cannot. This release takes that safety fallback. **It does not implement or enable session creation.**

## Delivery and safety decision

The current source is the complete reviewed `desktop-bridge-v1` contract: 19 tables, 90 columns, 19 index entries, 28 FK mappings, five defaulted columns, no checks or triggers. The historical contracts, default definitions, migration artifacts and all database records are untouched. No additional schema variant is admitted. The old baseline-to-session-MVP migration must not run against this desktop database.

Implemented:

- Volunteer Schedule Session: a working, explicitly read-only plan form with registered library, approved service, multiple approved requests, title, date, Timeslots start/end, platform, HTTPS meeting URL and note. Its action is **Validate Session Plan**, not an inactive Save button. Cancel opens My Sessions. Validation clearly says not saved/not reserved. Changing the form clears the previous preview.
- Volunteer Manage My Sessions and View Details: only the owner's services at current registered libraries; one session with multiple requests is shown once, with **Linked Requests** rather than attendance counts.
- Library User Available Sessions, View Details and Join Session: only sessions connected to that person's approved requests and exact current local membership. The join route rechecks identity, scope, service/request eligibility, URL and the recorded join window before redirecting. It writes no participation or audit/financial record.
- Admin Online Sessions and Librarian Session Reports: read-only scoped lists/details. Recorded status and note are shown as recorded; there is no automatic completion/outcome inference, attendance count or oversight meeting URL.
- Production Admin/Librarian dashboard/report status summaries and Library User available-session counts reuse the same verified binding source. A status grouping is not a completion certificate. Historical stages retain unavailable states.
- Existing theme, header Logout, hamburger/outside/Escape/automatic closing, nested menus, table/filter/dialog components and responsiveness are reused. No menu/submenu is removed or renamed.

### Why writes remain closed

The four `Sessions_meetings` FKs are enabled/trusted and can be reused, but are independent and nullable. They do not establish the following invariants:

| Invariant | Present enforcement |
| --- | --- |
| Every managed bridge has session, request and matching service | None; nullable columns and separate FKs |
| All requests in one session concern one service/library/owner | None; one session can have arbitrary bridge rows |
| A request has at most one active reservation | None; PK is only `sr_id` |
| A retry identifies the same scheduling operation | No durable key or request fingerprint |
| The exact `llid` was selected and preserved at scheduling | No stored `llid`; only `Service_requests.luid` |
| Schedule time is typed, unambiguous and immutable as required | Nullable legacy varchar dates/times |

`SERIALIZABLE`, locked eligibility checks and the existing exclusive application lock could serialize **cooperating application writers**. They are useful but do not persist ownership/operation identity or prevent a different writer from inserting a conflicting bridge after commit. An identical-payload heuristic cannot reliably distinguish a retry from a deliberate new package session. A single-column bridge FK also cannot enforce request/service consistency. With no native restored-SQL-Server concurrency evidence and no approved database protections, enabling a writer would overstate the safety established here.

Accordingly, every role's POST/PUT/DELETE session operation remains HTTP 405. No session writer, hidden environment switch or partially implemented migration is added. All existing workflow flags stay false; the new read model and read-only validator are explicit reviewed capabilities separate from those gates. Attendance certification, package completion, joined-session history, wallet enrollment and credit posting remain disabled. There is **no** insertion/rollback/concurrency test for an implemented scheduler because no scheduler is enabled; tests instead prove concurrent attempts cannot start a write transaction. SQL Server insert-failure/rollback/race tests are prerequisites for a later writer.

## Exact current read authorization

`backend/sessions/repository.js` uses parameterized queries through the existing guarded read transport. Inspection first determines availability, and the transport then checks the **full** schema again inside the actual data transaction, requiring `desktop-bridge-v1`. A race to another recognized stage aborts before bridge SQL; a partial/unknown stage fails closed. Existing authentication/other read isolation is unchanged. Session reads use SERIALIZABLE plus the existing shared application lock so aggregate, anti-join and detail checks hold stable data/range locks until commit, including against ordinary noncooperating DML. This is not a claim of protection against a privileged database owner changing constraints/permissions.

The SQL source validates **every bridge row for the session**, not merely one convenient matching path:

1. Bridge request/service/session must resolve; bridge service must equal request service.
2. Service and request must use the unique normalized Approved status. No reference rows are initialized automatically.
3. Service ownership resolves through Services → Volunteers_libraries → Volunteers → Persons and Libraries. The person must currently be a Volunteer with exactly one role-table assignment; one current local Volunteer membership must exist.
4. Request ownership resolves through Library_users → Persons and the **one** current Libraryusers_libraries row in that same service library. Conflicting roles, missing/duplicate local registrations and revoked membership on a compatible stage never authorize access. Desktop has no invented revocation columns. Other reviewed stages do not enable the bridge feature at all.
5. All bridge rows must satisfy those checks; duplicate request rows, different services, owners or libraries invalidate the whole session. Orphans, NULL/mismatched links and unlinked historic sessions remain hidden and unchanged, even if their title/note names a library.
6. SQL rechecks the requesting actor: Admin through Itadmins assignment; Librarian through Operators assignment; Volunteer through ownership; Library User through that person's own valid linked request. An optional browser library ID is verified by existing middleware and further restricts this SQL; it never grants scope. Individual ID details, counts, status summaries and join redirects use the same source.

No participant list, other learners' names/reasons, password/hash, other-library wallet, raw join URL for oversight roles or fabricated outcome is returned. Volunteer plan options contain requester names/reasons only for their own eligible requests. Notes on a session are shared session notes, not attendance evidence.

Library Users receive a meeting URL only for a uniquely named Scheduled or Live status **during** the valid recorded start-inclusive/end-exclusive interval, 10:00–18:00 in South African time (UTC+02:00). Old ambiguous date strings disable joining; they are not parsed using server locale. Completed/Cancelled/unknown/ambiguous statuses, malformed times and unsafe URLs never yield a join link. Volunteers can view their own well-formed meeting URL outside that learner join window. No outbound meeting fetch is performed by the server. URLs require HTTPS, no credentials/control characters/backslashes/nonstandard port, no literal IP or local hostname; this is syntactic validation, not DNS ownership verification.

## Plan validation

Options are read from real Timeslots and current owned Approved requests. Times accept unambiguous ASCII 24-hour `H:mm`/`HH:mm`, optional `:00` seconds, or explicit AM/PM; invalid/out-of-range/control-character rows are omitted without repair. Stored choices longer than 15 characters are also excluded because Online_sessions time fields are smaller than Timeslots.timeslot (30). The server receives slot IDs, looks them up again, validates 10:00–18:00, end after start, an ISO civil date and future start in UTC+02:00, and returns the **stored** time strings. No Timeslots FK is assumed or introduced.

The server checks every submitted request against the exact owned service and library. All existing bridge references exclude a request from planning, even NULL/unknown/cancelled historical links: this deliberately conservative preview does not decide future cancellation/reuse policy. Duplicate IDs, missing/pending/rejected/unregistered/cross-service/cross-library requests, ownership fields, invalid dates/times, oversized fields and unsafe URLs are rejected. Plans allow 1–100 requests. A valid plan is a snapshot, not a reservation, idempotency record, database-encoding validation or promise that a later Save will succeed. Neither Scheduled-status initialization nor implicit defaults are executed.

## Proposed minimum non-destructive managed scheduling extension

**Proposal only; separate review/approval and a new exact contract are required. No DDL is provided or run in this milestone.** Preserve all 19 existing tables/columns/records and their relationships. Do not add Online_sessions.request_id, introduce a Timeslots FK, recreate Session_participants, infer historic owners or backfill old bridges.

Use existing Online_sessions for the legacy display fields and Sessions_meetings for one row per selected request. Add two tightly scoped managed extensions; they are scheduling bindings/reservations, **not attendance, wallets or financial tables**:

### 1. Proposed `Session_schedules`

| Column | Proposed type/nullability and purpose |
| --- | --- |
| session_id | int NOT NULL PK/FK Online_sessions.session_id; only newly managed sessions enroll |
| service_id | int NOT NULL; one service per session |
| vlid | int NOT NULL; frozen exact owning Volunteer membership |
| library_id | int NOT NULL; same library as that membership |
| created_by_person_id | int NOT NULL FK Persons.person_id; actual authenticated creator |
| operation_key | uniqueidentifier NOT NULL UNIQUE; one durable client operation, checked with owner and fingerprint |
| payload_hash | binary(32) NOT NULL; canonical requested fields and sorted unique request IDs, to reject key reuse with another payload |
| starts_at / ends_at | datetimeoffset(0) NOT NULL; typed UTC+02:00 times, same local date, 10:00–18:00, end > start |
| lifecycle | varchar(20) NOT NULL; explicit Scheduled/Live/Completed/Cancelled enumeration; no clock-driven completion |
| created_at_utc | datetime2(3) NOT NULL; explicitly supplied trusted clock |

Candidate keys on existing `Services(service_id,vlid)` and `Volunteers_libraries(vlid,library_id)` permit composite FKs that prove service→exact owner→library. Existing PKs make these candidate tuples unique without deduplication/backfill. Add `UNIQUE(session_id,service_id,library_id)` to the new table for the binding FK. Cross-table creator role/ownership, reference status mapping, current eligibility and legacy-field consistency still require the controlled transaction; FK presence alone is insufficient. Lifecycle-to-Statuses mapping must be explicitly reviewed, with missing/duplicate names blocking saves rather than creating rows.

### 2. Proposed `Session_request_bindings`

| Column | Proposed type/nullability and purpose |
| --- | --- |
| sr_id | int NOT NULL PK; one managed extension per Sessions_meetings row |
| session_id / request_id / service_id | int NOT NULL; exact bridge tuple |
| luid | int NOT NULL; requesting Library User |
| llid | int NOT NULL; frozen exact local Library User membership |
| library_id | int NOT NULL; same library as schedule and selected membership |
| released_at_utc | datetime2(3) NULL; active reservation while NULL |
| released_by_person_id | int NULL FK Persons; required together with release time/reason |
| release_reason | varchar(300) NULL; nonblank with the other release fields |

Required keys/relationships, all enabled/trusted and NO ACTION:

- Candidate key `Sessions_meetings(sr_id,session_id,request_id,service_id)` and a matching composite FK from the extension bind its tuple to the actual existing bridge. sr_id is already unique, so adding this key does not require historic tuple deduplication, even though non-PK fields stay nullable on unmanaged rows.
- Candidate key `Service_requests(request_id,service_id,luid)` and matching FK ensure the request/service/requester match. Existing request PK proves uniqueness without modifying records.
- Candidate key `Libraryusers_libraries(llid,luid,library_id)` and matching FK ensure exact local membership ownership.
- Composite FK `(session_id,service_id,library_id)` to Session_schedules ensures one service and library across all managed request bindings.
- Unique `(session_id,request_id)` prevents a duplicate bridge request within a managed session.
- Filtered UNIQUE `(request_id) WHERE released_at_utc IS NULL` provides an atomic active reservation. The conservative proposed policy is one active session reservation per request; whether later nonoverlapping sessions may be reserved simultaneously needs explicit product approval. Do not silently interpret a package as finished or release a reservation at end time.
- A release check must enforce either **all three release fields NULL** or **all present and nonblank**; SQL UNKNOWN must not bypass it. Cancellation/completion release authority and race behavior require review; users may not supply release/provenance fields directly.

Only the managed extensions receive NOT NULL/check/uniqueness requirements. Legacy rows stay outside them and remain read-only/unverified; no blanket NOT NULL alteration or deletion of legacy bridge data is needed. Foreign keys prevent deleting/changing managed membership identities while referenced. Existing Admin history/reference guards must understand the new tables before the new contract is admitted. Any future soft-revocation columns must be enforced consistently across all old/new endpoints before activation.

### Controlled transaction and permissions required before enabling a writer

Under a least-privilege Windows-authenticated application identity, use a reviewed stored procedure or equally constrained write boundary; grant only its required execution and prevent direct DML on managed session context/bindings/bridge/scheduling fields. Preserve existing authorized Admin/role writes separately. Database owners/sysadmins remain trusted operators and can bypass permissions; they must not be treated as untrusted app clients.

The transaction must acquire the common exclusive application lock, use SERIALIZABLE, verify the exact source contract, reload actor/role/registered library, lock owner/service/request/status/membership/Timeslots/reservation rows and reject any conflicting or ambiguous binding. Resolve exactly one Scheduled reference status; supply all defaulted fields explicitly. Claim the operation key and active request reservations in the same transaction as **one** Online_sessions insert plus **N** Sessions_meetings and binding inserts. Roll back everything on any validation, encoding, constraint or insert failure. A repeated key with identical authenticated owner and canonical payload returns the existing session; a different owner/payload gets a conflict without exposing another owner's session. The database unique keys, not just application prechecks, decide concurrent duplicate winners. Deadlock/timeout errors return a retryable conflict without partial success.

All future writers and readers must validate the full managed binding set. Prevent direct mutation of managed context and scheduling identity through generic CRUD. Keep legacy bridges visible only through the conservative reviewed read policy. A release/cancellation is an explicit authorized transaction, never deletion of evidence or automatic financial settlement.

## Approval, testing and rollback sequence

1. Review the two-extension proposal, exact columns/keys/permissions, active-reservation/reuse policy, status mapping, canonical operation fingerprint and typed-time rules. Funding and package-price policy remain unresolved and unrelated to scheduling activation.
2. Obtain a fresh private metadata-only export. Prepare desktop-source-specific expansion scripts and a separately reviewed exact target contract, compatibility/reference/revocation changes and private preflight diagnostics. Keep the historical migration untouched.
3. On an explicitly authorized disposable restored copy, verify all four roles before and after expansion, unchanged historic row counts/content, trusted FK/check state, default avoidance, encoding, identity output and Windows driver behavior. Do not infer old sessions from titles/notes. Do not write to the real SAVAGEZA instance from cloud tests.
4. Test concurrent **separate SQL connections/processes**: same operation key/same payload; same key/different payload; same request/different keys; overlapping actors; duplicate/inconsistent bridge; removal/revocation or approval change during save; external allowed DML; cancellation vs reservation; lock timeout/deadlock. Verify exactly one winner and no partial session/bridge/context/binding writes. Inject failure at each insert and before commit. Test parameter tampering, CSRF, guessed IDs, cross-library/role access and leakage through lists/details/redirects/CSV/counts.
5. Approve DDL execution separately, then reference initialization separately if needed, then the fully tested writer activation separately. Do not assume a merged UI/design PR authorizes any of these. Educational attendance verification and completion remain a later milestone; wallet enrollment and credit posting retain their own approvals/funding blockers.
6. Rollback before any managed rows: disable the future writer, stop traffic, remove new FKs/checks/keys/tables in reverse dependency order **only after an empty/provenance preflight**, and restore the exact source contract. Preserve all original rows and defaults. Once managed records exist, use forward compatibility/disable-and-repair or an explicitly approved full backup restore; do not drop evidence or delete new rows to force downgrade. Restore requires a cutover/replay plan for unrelated changes after the backup. Current read-only release rollback is simply redeploying merged PR #10; there is no database rollback because this release performs no DDL/DML.

## Endpoints and local Windows verification

| Endpoint | Behavior |
| --- | --- |
| GET /api/{admin,operator,volunteer,library-user}/sessions | Scoped list; search, status, ISO dateFrom/dateTo, pagination, optional verified libraryId |
| GET /api/{role}/sessions/:id | Same whole-session authorization; 404 for unscoped/ambiguous/unlinked IDs |
| GET /api/library-user/sessions/:id/join | Fresh authorization and join-window validation, then 302 to safe external URL; otherwise 404/409; no attendance write |
| GET /api/volunteer/session-scheduling | Current own approved/unassigned request/service and actual usable Timeslots options; creation disabled |
| POST /api/volunteer/session-scheduling/validate | Authenticated/CSRF-protected read-only plan validation; saved=false and writingEnabled=false |
| POST/PUT/DELETE session paths | 405; no session write transaction starts |

Use Node 22.13+ (Node 24 LTS recommended); the test-only SQLite adapter uses the built-in node:sqlite. No new npm dependency is installed. On Windows, check out this branch, preserve your .env and use the existing Windows Authentication settings `DB_SERVER=SAVAGEZA`, `DB_INSTANCE=SQLEXPRESS`, `DB_NAME=TIMETOCREDITDB`. Then:

```powershell
npm ci
npm run check:db-stage -- schema-updated.json
npm run check
npm test
npm start
```

Expect desktop-bridge-v1. If schema has changed, export metadata read-only with `npm run inspect-db -- --output schema-m2-review.json` and check that file; do not relax contracts or run migrations to force acceptance. Existing current records determine whether sessions/options exist; an empty result does not authorize seeding real records. No timeslot/status values are inferred from the metadata export.

Log in with existing authorized accounts. Check the unchanged role/library dashboards and menus; review Sessions at each allowed library. For Volunteer, validate a future plan only if genuinely eligible requests and Timeslots already exist. Confirm the result explicitly says not saved. For Library User, only their own approved linked requests grant visibility; links appear during the actual recorded time. Never claim a link click as attendance. Test absence of access to known other-library/unrelated IDs without exposing their contents. Use a disposable restored copy for any future mutation/rollback testing; do not prepare or modify real database records for automated tests.

Automated checks: `npm test`, `TEST_SCHEMA_STAGE=desktop-bridge-v1 npm test` (PowerShell: set `$env:TEST_SCHEMA_STAGE` for the second run), `npm run check`, and all seven `test:browser*` scripts including the new `test:browser:sessions`. Browser scripts run only isolated fixtures, with desktop/laptop/mobile/landscape coverage in existing suites and four-role desktop/mobile session coverage in the new suite. They do not connect to SQL Server or external meetings.

`test/sessions.test.js` exercises the production session CTEs against in-memory SQLite through a deliberately narrow SQL dialect adapter and simulated native transport/schema metadata, plus real Express/bcrypt/session/CSRF HTTP flows. It verifies join/anti-join logic and required SERIALIZABLE selection; it does **not** certify SQL Server syntax/plans/native locks or real restored-copy concurrency. The existing nine native SQL migration tests remain opt-in/skipped and the historical migration is inapplicable to desktop. Local driver/permission/query verification is required; no live database access was available or attempted here. Browser tests use synthetic future dates and a fixed clock, never real meeting outcomes.

The fresh 26 October `npm audit --json` reports **four high-severity package findings**: @azure/msal-node 6.0.1, @azure/identity 4.14.0, tedious 20.3.8 and mssql 12.7.11. They trace to the same [MSAL advisory GHSA-xcx6-jx8p-x3h5](https://github.com/advisories/GHSA-xcx6-jx8p-x3h5); the earlier report counted the first two, while the current audit also propagates it to tedious/mssql. The advisory describes authorization-code parameters reaching an attacker-controlled endpoint, with a fixed MSAL line >=7.1.0; npm currently reports fixAvailable=false for this installed graph. Production uses mssql/msnodesqlv8 with Windows Authentication, not the affected MSAL authorization-code flow, but the installed dependency findings remain unresolved and must be reviewed rather than dismissed. No package version/resolution changes in this milestone; the lockfile's only change is the Node engine minimum to 22.13 for the test adapter.

Validation completed in cloud: 356 passed, zero failed and nine opt-in native tests skipped in **each** of default and desktop fixture configurations; all six existing browser suites (24 viewport cases) plus the four-role session suite (eight desktop/mobile cases) passed. Syntax, whitespace and historical generated-migration consistency checks passed. These fixture/SQLite results do not certify live SQL Server execution or authorize schema changes.
