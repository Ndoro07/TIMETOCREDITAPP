# Group scheduling application wiring — production disabled

> Historical bridge-based guidance. For the current Session_participants database, see [the participant adaptation guide](PHASE7_SESSION_PARTICIPANTS.md). Do not apply these former migration/deployment steps to the new database.

This follow-on development branch starts at PR #12 (`3381c0a`), which remains draft and unmerged. Inspection confirmed its proposed writer already performs one Online_sessions insert using OUTPUT INSERTED.session_id, then one Sessions_meetings/binding insert per selected approved request. Its native transaction adapter, candidate migration and contracts are reused unchanged. No SQL Server connection or migration is needed for the work here.

## Application changes

- `backend/sessions/creation-service.js`: an application service with the existing production Phase 7 capability closed by default and no configured commit adapter. Both an open capability and an adapter are necessary. The adapter must revalidate and commit atomically before returning. The response exposes only created session fields/counts, without internal metadata. No environment variable opens this capability.
- `backend/app.js`, `backend/volunteer/routes.js`: a dependency-injected creation service and POST /api/volunteer/sessions. Existing fresh identity, Volunteer role and CSRF middleware remain mandatory. The route checks selected library membership, query scope and an Idempotency-Key UUID. Successful new/replayed fixture operations return 201/200. The normal application returns 405 without starting a write transaction; its planning options continue to report writingEnabled=false. PUT/DELETE session routes stay closed.
- `frontend/sessions.js`, `frontend/admin.js`: the existing multiple-selection form shows a selection count, posts all selected request IDs in one operation and supports the future success/details/My Sessions flow. The label remains Validate Session Plan unless the server advertises an available creation service. Inputs are disabled during submission. A UUID keyed by authenticated owner and canonical payload digest survives an uncertain response in sessionStorage; unchanged retries reuse it. Storage contains no meeting URL or request payload. A successful response removes the key and replaces the form, preventing another submission from that form. Reloads do not restore sensitive form data: check My Sessions after an uncertain result, particularly if the requests are no longer offered as unassigned. HTTPS or loopback secure-context browser crypto/storage is required for future creation.
- `fixtures/session-app.js`, `fixtures/session-creation-app.js`: isolated transaction fixtures run the actual proposed writer core and production eligibility/read CTEs. SQLite checks relational reads; insert/rollback/serialization behavior is modeled. Only these fixtures inject an open capability and an in-memory commit adapter. They never open SQL Server or import the native copy adapter.
- `test/session-creation-app.test.js`, `scripts/browser-session-creation.js`: real HTTP/login/session/CSRF tests plus desktop/mobile browser creation and lost-response replay. The browser script runs directly with `BROWSER_EXECUTABLE=/usr/bin/chromium node scripts/browser-session-creation.js`; package manifests/lockfiles are unchanged.

The guarded SQL core still rechecks every approved request and its exact service/library/member inside one transaction. Historical assignments block reuse, reservations use the proposed unique protection, and both Volunteer and learner overlaps are checked across services. The application makes one creation call for the whole selection, never a per-learner session call. The request/service/bridge relationships and all historical records remain intact.

## Viewing and joining

Existing My Sessions and Available Sessions queries reuse the verified whole-session binding source. The newly linked session appears once for the Volunteer and is available only to learners with their own approved linked request and exact current membership. Direct/guessed ID and join URLs are reauthorized, including status, safe HTTPS URL and start-inclusive/end-exclusive South African joining window. No learner roster, attendance certificate or time-credit award is created by viewing or joining.

The tests verify newly created fixture records flow through these existing production read queries. They also verify a different Volunteer cannot schedule an overlapping session for the same learner, and unchanged retries resolve to the same identity.

## Required before Create Session can be enabled

The normal app has neither an open sessions capability nor a production commit adapter. Do not turn these on merely because mocked tests pass.

1. Follow [the separate desktop restored-copy guide](PHASE7_AUTOMATIC_SESSIONS.md). SAVAGEZA\SQLEXPRESS/TIMETOCREDITDB remains live and is not a test target. Native migration, rollback, preservation, multi-connection concurrency, failure and least-privilege tests are still unrun here.
2. Verify a fresh desktop source export and the exact proposed target. Complete all-role read/authentication/history compatibility for the target schema before admitting it; the current production schema guard intentionally rejects that new schema.
3. Implement and review the restricted execute-only production write boundary and adapter. The privileged native rehearsal adapter is not suitable for an application route and is not wired into this application. Verify direct DML is denied and the operation-key/ownership/overlap protections cannot be bypassed by the application identity.
4. Obtain separate approvals for live DDL, any reference initialization, and writer activation. Then wire only the reviewed adapter and open the capability as an explicit reviewed code change. Re-run HTTP/browser/security/native tests against that boundary before enabling the UI. Retain the existing navy/cream/white/gold design and routes.

No production activation, DDL, dependency/schema-contract change or merge is included in this follow-on. The legacy SQL artifacts and proposed PR #12 migrations are unchanged.

## Validation in this branch

- Default `npm test` and `TEST_SCHEMA_STAGE=desktop-bridge-v1 npm test`: **403 passed, zero failed, 13 native tests skipped in each run**.
- The 14 new HTTP/service tests cover one session/two request links, authorized learner visibility/joining, same-key replay, conflicting operations, identity/role/library/CSRF rejection, invalid times/URLs, changed eligibility, cross-Volunteer learner overlap and rollback at every insert stage and modeled commit failure. A supplied adapter is still rejected while the production capability is closed.
- All seven existing browser suites passed. The new browser script also passed at 1440×900 and 390×640, including a response lost after commit followed by an unchanged-key replay and one My Sessions entry.
- JavaScript syntax checks, both migration-artifact consistency checks and whitespace checks passed. No native SQL, DDL or live account test ran. The SQLite/transaction models do not establish SQL Server concurrency, encoding, permission or migration correctness.
