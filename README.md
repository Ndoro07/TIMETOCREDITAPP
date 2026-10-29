# Library Learning Services and Credits System

## Lecturer code walkthrough

Start with [Code Review Guide](docs/CODE_REVIEW_GUIDE.md) for a step-by-step
explanation of the project architecture, the four roles, where the database is
read and written, session creation, attendance, time credits and verification.
It is an index to the actual source files, not a substitute for running tests.

## Design methods and user guide

The project uses user-centered, iterative, modular, database, process and role-based design. Read [Design Methods Implementation](docs/DESIGN_METHODS_IMPLEMENTATION.md) for the mapping to real modules, the verified Crow's Foot relationships, workflow and test checklist. The responsive [How It Works page](frontend/guide.html) is available at `http://127.0.0.1:3000/guide.html` and from both the homepage and workspace header. The guide does not enable unavailable session or credit features.

INF3 university project with session-based authentication, mandatory library membership, the Phase 3 Admin management module, the Phase 4 Librarian workspace, the Phase 5 Volunteer workspace and the Phase 6 Library User workspace. Includes authorized user/membership management, assigned-library editing, shared-reference CRUD, own-profile/password changes, scoped oversight and CSV reports. No database migrations are run. See [Admin functionality, policies and limitations](docs/ADMIN.md).

## Windows setup (VS Code / PowerShell)

1. Install Node.js 24 LTS (Node 22.13 or later supported), Git, and Microsoft ODBC Driver 18 for SQL Server. Use matching 64-bit Node and ODBC installations. The native msnodesqlv8 dependency may require Visual Studio C++ Build Tools if a prebuilt binary is unavailable.
2. Clone the repository, check out `phase-7-milestone-2` for this review, and open its folder in VS Code.
3. Run `npm ci`. If you do not already have `.env`, run `Copy-Item .env.example .env`. Preserve any existing settings.
4. Configure `.env`:

   ```dotenv
   PORT=3000
   DB_SERVER=SAVAGEZA
   DB_INSTANCE=SQLEXPRESS
   DB_NAME=TIMETOCREDITDB
   DB_ODBC_DRIVER=ODBC Driver 18 for SQL Server
   DB_ENCRYPT=true
   DB_TRUST_SERVER_CERTIFICATE=true
   SESSION_SECRET=
   ```

   Generate a secret locally with the following command and place its output after `SESSION_SECRET=` in your ignored `.env`. Do not share or commit it:

   ```powershell
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```

   The server requires at least 32 characters and refuses to start without this setting. Never use a sample secret. Windows Authentication uses the account running Node, not SQL credentials.
5. Ensure the existing SQL Server Express service is running and your Windows account already has read access to the relevant `TIMETOCREDITDB` tables. Authorized management also needs the intended write permissions, full metadata visibility and application-lock access described in docs/ADMIN.md. Do not change records to make a test pass.
6. Run `npm start`, or `npm run dev` for automatic restart on backend file changes. Open `http://127.0.0.1:3000` locally, then select the login link. Sign in using an existing **username**, not email, and its existing bcrypt password.
7. To verify the actual connection independently, open `http://127.0.0.1:3000/test-db` or run:

   ```powershell
   Invoke-RestMethod http://127.0.0.1:3000/test-db
   ```

   Expected success: `{"databaseName":"TIMETOCREDITDB"}`. No connection to your laptop is attempted during the automated cloud tests.

`DB_SERVER` is the host only; `DB_INSTANCE` is the named instance. Together they select `LAPTOP-PK6NTIG6\SQLEXPRESS`. The ODBC driver name must exactly match an installed driver. Named-instance discovery can require SQL Server Browser and the instance's supported connection protocols. Diagnose these locally; do not expose SQL Server to the Internet for cloud testing.

`DB_TRUST_SERVER_CERTIFICATE=true` is for local SQL Express with a self-signed certificate. Use `false` with a properly trusted certificate. Encryption stays enabled. `.env` and `node_modules` are ignored by Git. The cloud can start the homepage and login page with a local SESSION_SECRET, even without database settings; login and `/test-db` then report unavailable.

## Phase 3 Admin module

The navy, cream and muted-gold Admin workspace has a responsive hamburger sidebar that closes after selection, outside click or Escape. The sidebar scrollbar is hidden while wheel, keyboard and touch scrolling remain enabled; Logout stays in the header. Services and Service Requests are available between Service Categories and Online Sessions. Use Manage Users/Add User/Register Existing Member, the assigned-library form, shared-reference View/Manage pages and own-profile/password forms. Saves refresh the current view; removals use confirmation dialogs and preserve history. Backend authorization uses the current session's assigned library.

The supplied schema metadata is captured as a structural contract. Every write transaction verifies that contract, rechecks Admin authority and uses serialized duplicate/dependency checks. Global person records, other-library memberships and credits are never deleted as part of membership removal. Shared profiles cannot be silently edited by one library. Cities, Locations and Categories are explicitly global.

On the current reviewed desktop bridge schema, Online Sessions provides read-only session lists/details and status summaries after checking every request/service/library binding. Historical stages retain unavailable states. Services, requests, credits and transactions remain read-only oversight. See [docs/ADMIN.md](docs/ADMIN.md) and [Milestone 2 safety/verification](docs/PHASE7_MILESTONE2.md).

## Phase 4 Librarian workspace

The Librarian workspace reuses the Admin design, header, nested sidebar and hidden scrollbar. It provides pending-service approval/rejection, read-only requests and Volunteer oversight, Library Members with library-specific numbers/balances, real dashboard counts, CSV reports and own-profile/password editing. The sidebar includes Dashboard, Services, Service Requests, Sessions, Library Members, Volunteers, Reports and My Profile. My Profile provides separate View Profile, Edit Profile and Change Password links. Logout stays in the header. The role displays as Librarian while the existing `Operator` role value, `Operators` table and internal routes remain unchanged.

Session Reports on desktop-bridge-v1 shows only sessions with coherent approved request/service relationships in the assigned library. Counts are linked requests, not attendance; recorded statuses/notes are not certified outcomes. Historical stages remain unavailable. See [Librarian functionality](docs/LIBRARIAN.md) and the [Milestone 2 safe-write proposal](docs/PHASE7_MILESTONE2.md). No proposed schema change is applied.

## Phase 5 Volunteer workspace

Volunteers use the same workspace design, header, nested sidebar and shared forms/tables as Admin and Librarian. They can offer Pending services at registered libraries, browse only their own offerings, approve/reject eligible requests for their approved services, view separate recorded membership balances, and edit their own profile/password. A registered-library selector scopes dashboard statistics and lists. All requested Services, Service Requests, Sessions, Time Credits and My Profile submenus have individual pages; Logout stays in the header.

On desktop-bridge-v1, My Sessions is scoped/read-only, and Schedule Session validates a multiple-request plan using actual Timeslots. Creation remains disabled pending separately reviewed database protections. Personal transaction history still awaits a membership ledger-account model. Request decisions never transfer credits. Existing services are read-only to preserve Librarian approval. See [Volunteer functionality](docs/VOLUNTEER.md) and [Milestone 2 limitations and Windows verification](docs/PHASE7_MILESTONE2.md). No schema change is applied.

## Phase 6 Library User workspace

All four roles now use the shared workspace template, design and navigation. Library Users browse only Approved services at current registered libraries, filter by category/library, submit Pending service requests, view their own requests and Volunteer responses, see separate membership balances, and edit their own profile/password. Every requested Services, Sessions, Time Credits and My Profile submenu is individually accessible; Logout stays in the header.

A Pending or Approved request blocks a duplicate for the same service; exclusively Rejected requests may be submitted again. Submission never deducts credits. On desktop-bridge-v1, Available Sessions verifies the user's own approved linked request and local membership; Join Session revalidates eligibility during the recorded session window. Opening a link records no attendance. Joined Sessions and Transaction History remain unavailable. See [Library User functionality](docs/LIBRARY_USER.md) and [Milestone 2 access rules](docs/PHASE7_MILESTONE2.md). No schema changes are applied.

## Authentication and library access

The app reads the existing Persons, Itadmins, Operators, Volunteers, Library_users, Volunteers_libraries, Libraryusers_libraries and Libraries tables directly using parameterized SQL. It never creates views, changes table structures or repairs data automatically. Explicit authorized Admin actions can now create/update accounts, update passwords and safely remove permitted memberships or unused references. Metadata inspection remains read-only; automated tests never connect to the live database. The account must have exactly one matching role-table record and at least one valid Libraries membership; record counts alone prove neither.

- Admin and Librarian dashboards show the single library assigned by their role row.
- Volunteer and Library User dashboards show all valid registered libraries, with a backend-validated filter when more than one is available.
- Unauthenticated dashboard requests redirect to login. Wrong-role dashboards and cross-library requests are rejected by the backend.
- Missing/inconsistent roles or missing memberships produce a safe contact-administrator message after valid credentials. Invalid credentials, invalid hashes and ambiguous usernames produce the same generic login error. No automatic repairs are performed.

Passwords must be correctly formatted bcrypt hashes with cost 4–15; input is limited to 72 UTF-8 bytes. Ten login attempts per IP per 15 minutes are allowed. The session ID is regenerated after login. Password changes rotate the current session and revoke other sessions on their next protected request using an HMAC credential fingerprint. Logout requires a session CSRF token and destroys the session. Role and membership records are reloaded on each protected request.

See [the authorization contract](docs/AUTHORIZATION.md) for reusable helpers, future API rules and session security details. This local development app uses in-memory sessions and rate limits; sessions are lost on restart. A persistent/shared session store and HTTPS are needed before public deployment. Setting `NODE_ENV=production` requires HTTPS for Secure cookies; use normal development mode for local HTTP.

## Phase 7: preparing safe Save Session testing

The Volunteer Create Group Session page validates registered-library requests and currently linked scheduling conflicts against the reviewed participant schema. **This is a preview, not a saved session.** All production session-write/attendance/credit flags remain disabled.

The next milestone is a separately authorized SQL Server **disposable restored-copy** rehearsal. A new opt-in **read-only** preflight (`npm run preflight:writer-copy -- --read-only`) checks the isolated copy's server identity, disposable marker and full exact schema; it never connects automatically during app startup or standard tests. Do not run it against the working SQL Server. See [copy preparation and remaining writer blockers](docs/PHASE7_SAFE_WRITER_COPY_PREFLIGHT.md).

## Automated checks

```powershell
npm run check
npm test
npm audit --omit=dev
npx playwright install chromium
npm run test:browser
npm run test:browser:writes
npm run test:browser:sidebar
npm run test:browser:librarian
npm run test:browser:volunteer
npm run test:browser:library-user
```

By default, checks use isolated in-memory repository fixtures, real bcrypt comparisons, real Express routes and real server-side sessions. Native restored-copy tests are skipped unless explicitly opted in as described below; default checks never connect to SQL Server or modify the real database. They cover login for every role, invalid credentials/hashes, inconsistent roles, missing and multiple memberships, cross-library and wrong-role denial, session regeneration, CSRF, rate limiting, logout, membership revocation and record-level authorization helpers. Admin tests additionally cover user/reference CRUD, exact-identity registration, shared-profile policy, safe removal, concurrency, number exhaustion, rollback, SQL adapter guards and credential-session revocation. Librarian tests cover local membership slices/counts, scoped list/detail SQL, service status resolution/concurrent decisions/rollback, read-only boundaries, metadata failure and unlinked-session non-disclosure. Volunteer tests cover multi-library ownership, exact-duplicate offerings, request eligibility/mismatches/concurrency/rollback, separate balances and no settlement side effects, safe session/history limits and profile/password flows. Library User tests cover Approved-only browsing/category filters, exact account isolation, request creation/duplicates/concurrency, membership revocation, private request ownership, Volunteer responses, safe session/attendance/history limits and own-profile/password flows. Phase 1 HTTP tests remain included. Syntax checks include backend, frontend, scripts and tests.

The Phase 6 production audit reports two inherited high-severity findings in `@azure/identity` and `@azure/msal-node`, reached through `mssql → tedious` ([GHSA-xcx6-jx8p-x3h5](https://github.com/advisories/GHSA-xcx6-jx8p-x3h5)). Installed MSAL 6.0.1 is affected; patched MSAL 7.1.0+ exists, but the current Azure Identity release requires MSAL 6. Although npm marks a fix available, `npm audit fix --dry-run` proposes zero dependency updates within the current ranges. This application configures Windows Authentication through `mssql/msnodesqlv8`, not Azure OAuth. No untested transitive-major override or lockfile change is included; review the inherited advisory and upstream update before deployment. Earlier Phase 5 documentation records the four findings reported at that time.

The repeatable `npm run test:browser` Chromium smoke check uses isolated fixtures. Install its browser once with `npx playwright install chromium`. Phase 2 checks previously verified login, password toggle, dashboard rendering and logout for all four roles, multi-library selection, and a 390px mobile layout. It did not connect to the laptop database.

## Still verify on your Windows laptop

1. `/test-db` reports `TIMETOCREDITDB` using Windows Authentication and your installed ODBC driver.
2. An existing account for each role can log in if its bcrypt hash, role record and Libraries membership are valid. No account data is changed automatically if validation fails.
3. Each dashboard displays the correct name, role and assigned/registered libraries. Test a multi-library account's selector if one exists.
4. Manually change a dashboard URL to another role and `/api/dashboard?libraryId=...` to an unregistered library; both must be denied. Log out, then revisit a protected page; it must redirect to login.
5. Check the responsive login/dashboard layout and password toggle in your browser. The isolated browser smoke check does not replace checking your actual data and Windows browser or a real SQL Server integration check.

For actual SQL write validation, use a disposable restored copy on a separate SQL Server instance named `TIMETOCREDITDB`, as described in docs/ADMIN.md. The cloud tests and browser fixtures do not execute live T-SQL.

## Structure

- `frontend/`: preserved homepage, login page, shared dashboard assets, CSS and vanilla JavaScript.
- `backend/pages/`: dashboard HTML, served only through protected routes.
- `backend/app.js`: Express routes, session configuration, login and logout.
- `backend/database/admin-schema.json`: reviewed structural schema contract, with no user records.
- `backend/config/`: environment-based Windows Authentication configuration.
- `backend/database/`: parameterized identity/membership reads, metadata inspection and connection handling.
- `backend/admin/`: scoped read repositories, transactional write store, validation, management policies, protected Admin routes and session-relationship discovery.
- `backend/library-user/`: Approved member-scoped browsing, owned requests/credits, transactional requests, protected routes and safe unavailable states.
- `backend/volunteer/`: owned service/request/credit queries, transactional offerings and request decisions, protected routes and safe integration-status views.
- `backend/operator/`: assigned-library Librarian queries, protected routes and transactional pending-service decisions.
- `backend/auth/`: shared unique-status resolution, own-profile/password operations, session renewal, identity resolution, role paths, library and individual-record authorization helpers.
- `backend/middleware/`: fresh identity, role and CSRF checks.
- `test/`: isolated HTTP/authentication/authorization tests.
- `scripts/`: portable JavaScript syntax checks, structural schema export and isolated browser checks.
- `fixtures/`: test data, never used as an application fallback.


## Phase 7 Milestone 1 preparation

**Historical investigation (25 October 2026):** an older 86-column variation was reported, while the attachment then supplied contained the historical 82 columns. The subsequently supplied current 90-column desktop schema is separately reviewed below; do not run the historical SQL artifacts against it. See the [reconciliation history](docs/PHASE7_SCHEMA_RECONCILIATION.md) and [older attachment comparison](docs/PHASE7_ATTACHED_SCHEMA_COMPARISON.md).


See [PHASE7_MILESTONE1.md](docs/PHASE7_MILESTONE1.md) for historical baseline/session-MVP contracts, revocation compatibility, proposed SQL artifacts and approval/rollback instructions. Session writes, attendance, enrollment and posting remain disabled. Read-only desktop bridge views and plan validation are described below. No migration runs during startup, installation or normal checks.

`npm run inspect-db -- --output schema-before-m1.json` exports only metadata with CHECK/filter expression hashes, never SQL bodies or application records. `npm run check:db-stage -- schema-before-m1.json` validates it offline. `npm run prepare:session-sql` only generates local review artifacts; it never executes SQL.

Ordinary `npm test` still uses isolated fixtures; native SQL tests are skipped unless deliberately opted in. `npm run test:sql-copy` is exclusively for a separately restored, explicitly marked disposable instance, using the guide's exact opt-in/target checks; it must never target the real laptop instance. The harness rolls back its test work. Cloud checks cannot certify native migration correctness or approve production execution. The two inherited high-severity dependency findings remain unresolved and require separate remediation review.


For precise **offline-only** mismatch output, run `npm run check:db-stage -- schema-before-m1.json --json`. Use `--compare baseline-v1` or `--compare session-mvp-v1` to select the historical source/proposed target comparison. The checker lists structural object/property/default-presence differences without printing SQL/default definitions or application records; its acceptance rules are unchanged.


## Current desktop: secure access compatibility

The reviewed 26 October [19-table desktop variant](docs/DESKTOP_SCHEMA_COMPATIBILITY.md) is supported as `desktop-bridge-v1`, alongside unchanged historical contracts. It contains Sessions_meetings and Timeslots, five named defaults, and no participant table or Online_sessions.request_id. The contract validates exact supplied metadata; role/library authorization remains mandatory. No migration is required or executed for access compatibility.

Run `npm run check:db-stage -- schema-updated.json` locally; it should recognize desktop-bridge-v1. See the guide for Windows Authentication configuration on SAVAGEZA\SQLEXPRESS, read-only verification for all four accounts, exact object comparison, default-expression limits and the unresolved session/attendance design. Do not run the older proposed session migration against this different source schema.

## Phase 7 Milestone 2 safety fallback

[PHASE7_MILESTONE2.md](docs/PHASE7_MILESTONE2.md) lists the implemented four-role session pages, protected endpoints, Timeslots-based multi-request plan validation, strict whole-session authorization and guarded join links. The independent nullable bridge FKs cannot provide durable ownership/reservation/idempotency guarantees for a new scheduler. **Session creation remains closed**, as authorized by the brief's safety fallback. The document proposes the exact non-destructive managed scheduling extension and restored-copy concurrency/rollback review needed before a writer can be enabled. No Session_participants, financial/attendance tables, migrations, live records or passwords are created or changed.

Run `npm run test:browser:sessions` for the new four-role desktop/mobile session suite alongside all six existing browser suites. New SQL join/anti-join tests use test-only in-memory SQLite through a narrow dialect adapter; they are not native SQL Server lock/concurrency certification. Existing native SQL tests remain opt-in and must not target the real desktop.


## Phase 7 automatic session creation review

The [disabled writer implementation and desktop restored-copy guide](docs/PHASE7_AUTOMATIC_SESSIONS.md) build on Draft PR #11. Production session writes remain disabled. Review-only additive SQL, the proposed target contract and guarded native tests are separate from the historical migration; no live schema change or writer activation is authorized.

The [fixed-status group-session and guarded-adapter update](docs/PHASE7_GROUP_SESSIONS_STATUS_ADAPTER.md) adds checkbox selection, Create Group Session/My Sessions navigation, the existing numeric workflow mappings, and a closed execute-only SQL adapter. Its procedure is an unapplied review artifact. Native database work and writer activation remain separately gated.

For the database with the dropped bridge and three-column Session_participants, use the [participant adaptation and deployment guide](docs/PHASE7_SESSION_PARTICIPANTS.md). The backup table is preserved and is never an authorization source. Fresh complete metadata remains required for production schema admission; isolated fixture metadata does not enable writes.

The [read-only metadata v2 guide](docs/PHASE7_READONLY_METADATA_V2.md) documents the private Stage 1 export with default-expression fingerprints, identity seed/increment and database collation. It does not approve the participant schema or enable any write capability.
