# Backend authorization contract

## Milestone 2 session reads and planning

The [Milestone 2 guide](PHASE7_MILESTONE2.md) defines the reviewed desktop-only session capability. All list/detail/count/status-summary/join queries validate every bridge row, consistent service/request ownership, one current exact local membership, and the current role record/assigned library in SQL. Session reads use the complete schema guard, required desktop stage and SERIALIZABLE read/range locking. Meeting links require the requesting Library User's own approved request, a unique Scheduled/Live status and the recorded UTC+02:00 join window; the redirect rechecks those facts and never records attendance. Admin/Librarian receive no meeting URLs. Invalid/ambiguous legacy bindings remain hidden and unchanged.

Volunteer planning is read-only: actual Timeslots and current owned Approved unassigned requests are revalidated server-side. Its POST validator still requires CSRF and rejects browser ownership/provenance fields. Saved=false is explicit. Session writes remain 405; attendance/history, enrollment and credit posting remain closed. No historical contract, revocation policy, authentication mechanism or database record is changed.

## Current identity resolution

The session stores `personId`, a CSRF token and a secret-keyed credential fingerprint, plus express-session's cookie metadata. No role, library membership, password, or password hash is trusted from the browser or cached in the session. Protected requests compare the credential fingerprint to the current database password hash; password changes invalidate previous sessions on their next protected request.

Login checks `Persons.username` using a parameterized `VarChar(50)` query. Duplicate username matches are rejected. Password verification accepts bcrypt `$2a$`, `$2b$`, or `$2y$` hashes with cost 4–15; higher costs are rejected to bound server CPU use. Password input is limited to 72 UTF-8 bytes to avoid bcrypt's truncation ambiguity. Unknown usernames, wrong passwords, plaintext passwords, malformed hashes and unsupported hash costs all receive the same HTTP 401 response. No records or hashes are repaired automatically.

After password verification, and again on every protected request, `loadIdentity` reads Persons, all four role tables, and memberships using a parameterized `Int` person ID. Exactly one role-table row across all four tables must exist and match Persons.role exactly. Multiple rows, conflicting roles, missing roles and unknown role names fail closed. Membership joins include Libraries, so orphan library IDs cannot grant access.

- Admin: `Itadmins.library_id`, exactly one valid assigned library.
- Operator: `Operators.library_id`, exactly one valid assigned library.
- Volunteer: `Volunteers → Volunteers_libraries → Libraries`, one or more valid libraries.
- Library User: `Library_users → Libraryusers_libraries → Libraries`, one or more valid libraries.

Duplicate membership rows are collapsed for display. No valid library results in HTTP 403 with an administrator contact message. Invalid identities on a protected request destroy the session. Database failures return a generic HTTP 503 and grant no access. Role and membership revocation are checked on the next request. These reads do not change database records; as with any authorization read, they describe the database at the time of the read.

## Protected routes

- `GET /api/session`: obtains a CSRF token; returns only safe user fields if authenticated, revalidating membership first.
- `POST /login`: rate limited (10 attempts per IP per 15 minutes), CSRF protected, session regenerated on success.
- `POST /logout`: CSRF protected, destroys session and clears its cookie.
- `GET /dashboard/admin`, `/dashboard/operator`, `/dashboard/volunteer`, `/dashboard/library-user`: require current identity and the corresponding role. Anonymous page requests redirect to `/login`; wrong roles get HTTP 403.
- `GET /api/dashboard?libraryId=...`: authenticated and membership checked; omitted ID returns all accessible libraries. An explicit unregistered, malformed, repeated or out-of-range ID gets HTTP 403.

Dashboard HTML is outside the public static directory. All private responses use `Cache-Control: no-store`. The frontend uses textContent when displaying database fields, never localStorage or client-supplied role claims. Multi-library selectors call the protected API, which independently validates the selection.

## Rules for every future API

Admin user/membership, assigned-library, shared-reference and profile writes now exist in Phase 3, behind the same protected router. Service/request/session/credit workflow writes are not implemented. See docs/ADMIN.md for the complete Admin transaction and shared-profile policies. Do not add unprotected routes alongside the protected router in `backend/app.js`.

1. Register new APIs inside `protectedApi`, after `apiIdentity`. This reloads session-derived identity and valid membership; mutations additionally require the session's `X-CSRF-Token`.
2. Apply `requireRole` where an operation is role-specific.
3. Validate any browser-supplied library ID with `authorizeLibrary(req.identity, value)`. Admins and Operators must derive the target library from `req.identity.libraries[0]`; a submitted selector never overrides that assignment.
4. Parameterize SQL values. Filter list queries to authorized library IDs in SQL. Volunteers and Library Users must additionally have their role-specific visibility/ownership restrictions in those queries. Do not fetch an unrestricted list for frontend filtering.
5. For individual records, load the record from the database by a parameterized ID, including its actual library and owner through the necessary joins. Pass this server-loaded record to `authorizeRecord`; never pass req.body as that record. Map database ownership to `owner_person_id` and approval to `status` explicitly after inspecting the real feature schema.
6. Volunteers managing requests or scheduling sessions must use `ownerOnly: true` for their underlying service; scheduling also requires `approvedOnly: true`. Library Users browsing/requesting services must use `approvedOnly: true` and membership validation. Operators approving/rejecting must use their assigned library; Admin management targets must belong to their assigned library. Session eligibility, request ownership and credits require additional feature-specific checks when their schemas are known.
7. A library check does not prove ownership, approval, session eligibility or credit entitlement. Join dependent records back to their service/library and validate all applicable rules. For future writes, perform authorization and the write in one transaction/conditional statement so changes cannot race the authorization check.
8. Add allowed-access and tampered URL/body/record denial tests before shipping each new API.

The tests exercise these helpers with isolated data for all four roles. They do not establish compatibility with uninspected service/request/session/credit tables or test the laptop database.

## Session deployment scope

This phase is a single-process local university development app. The default express-session MemoryStore loses sessions on restart and is not a production store. Login rate limits are also process-local. Use a shared session store and distributed limiter before deploying multiple processes or a public service. No SQL-backed session store is used because this project must not create or change database records.

The session cookie is HttpOnly, SameSite=Strict, expires after 30 minutes, and is Secure when NODE_ENV=production. Use HTTPS and an appropriate session store before production; the current loopback HTTP startup is for local development. Do not set trust proxy without an explicit trusted reverse-proxy configuration. SESSION_SECRET must be a random value of at least 32 characters and must not be committed. Restart after changing it; existing sessions become invalid.

Admin writes recheck role/library authority inside SERIALIZABLE transactions using a transaction-owned application lock and a reviewed schema contract. Password changes rotate the current session/CSRF and return no hashes. Global Cities/Locations/Categories management is the explicit shared-reference exception; all other Admin operations remain scoped.


## Phase 4 Librarian APIs

`/api/operator` preserves the internal Operator role mapping, with Librarian captions in the interface. Every endpoint uses the freshly resolved `Operators.library_id`. Read APIs are dashboard, services, requests, members, volunteers, sessions, reports/CSV, own profile and read-only location choices needed by the profile form. Member/detail IDs are local membership `llid`; Volunteer/detail IDs are `vlid`. Parameterized SQL retains the library predicate on both list and ID lookups. Other-library selectors fail with 403 and other-library record IDs with 404.

Only `POST /services/:id/approve`, `POST /services/:id/reject`, `PUT /profile` and `POST /profile/password` can write. All require CSRF; the transaction revalidates role and assigned library. Service decisions recheck Pending and scope in the final UPDATE and preserve all other fields/history. Sessions remain unavailable until a reviewed relationship establishes ownership; metadata failure never falls back to unscoped session reads. See [Librarian policies and session limitation](LIBRARIAN.md).


## Phase 5 Volunteer APIs

`/api/volunteer` requires the freshly resolved Volunteer session identity. Reads join through `Volunteers.person_id=@personId`, owned `Volunteers_libraries` and real Libraries; optional `libraryId` selectors are membership-validated. Service/request/credit detail IDs retain these same predicates. Requests also require the requesting Library User's same-library membership before exposing request details. Another Volunteer at the same library has no ownership rights.

Only POST `/services`, POST `/requests/:id/approve`, POST `/requests/:id/reject`, PUT `/profile` and POST `/profile/password` can write. Every mutation requires CSRF, strict allowed fields and transaction-level role/membership checks. Offerings resolve the selected library to one owned `vlid` and use the actual Pending status. Request decisions recheck owned Approved service, Pending request and exactly one same-library requester membership; the atomic UPDATE repeats those predicates. No request decision posts credits or changes history. Librarian service-decision permissions do not grant request decisions.

Existing offered services, membership credits and registrations are read-only. Session and personal transaction endpoints inspect metadata and fail closed without selecting unlinked sessions or assuming a request transaction belongs to a Volunteer credit account. No schema or status repair runs. See [Volunteer restrictions and integration proposals](VOLUNTEER.md).


## Phase 6 Library User APIs

`/api/library-user` requires the fresh Library User identity and current `Library_users → Libraryusers_libraries → Libraries` memberships. Browse/count/detail SQL requires a uniquely resolved Approved status, current Approved name/uniqueness predicates and an authenticated same-library registration through the service's `Volunteers_libraries` row. Own-request SQL binds `r.luid` to the authenticated person and checks current registration at that service library, including on detail IDs and recent/count queries. Revoked memberships do not grant historical access. Credits select the exact owned `llid` row; no account inference from requests is used.

Only POST `/requests`, PUT `/profile` and POST `/profile/password` write, all with CSRF and transaction-level actor/membership checks. Request insertion rechecks Approved service, one requester membership, unique status names and no existing Pending/Approved request, and repeats those predicates in the final INSERT. Rejected-only history can be retried; unreviewed prior statuses require review. No credit deductions, decision permissions, service mutations, registrations or session joins are granted. Library User session/attendance/history APIs fail closed without querying unlinked records. See [Library User policy and limitations](LIBRARY_USER.md).


## Phase 7 schema and membership lifecycle compatibility

Milestone 1 accepts only the complete baseline-v1 or session-mvp-v1 contract, checking fresh metadata on production reads and inside existing write transactions. Partial/unknown stages and incomplete VIEW DEFINITION fail closed. Session reporting stays disabled even when the proposed request_id FK exists; no new session or financial API is enabled.

When revocation columns exist, all three must be NULL for current membership access. Identity resolution, member directories/counts, own service/request/credit queries, profile transaction guards and final service/request DML enforce this. Admin and Librarian assignments still come from Itadmins/Operators. Other active libraries remain available. Retained assigned-library Admin history is not participant authorization. Registration creates a new zero membership and preserves revoked records/numbers; it never retargets old ownership. Reference checks include the new trusted FKs without hiding history.

New APIs must use the guarded read helper and existing transaction capabilities; internal SQL active-membership directives resolve only after complete-stage validation, never from browser input. Do not cache an old schema decision, ignore revocation with a feature switch or fall back to unfiltered SQL on metadata failure. Read transactions take the shared application lock; writes/migrations take its exclusive form. See [PHASE7_MILESTONE1.md](PHASE7_MILESTONE1.md) for coverage, deployment and rollback restrictions. No real migration execution is authorized by these compatibility changes.


## Reviewed desktop bridge variant

`desktop-bridge-v1` admits the exact 26 October 19-table metadata. Its explicit membership policy uses existing role/membership rows without nonexistent soft-revocation columns. The session-MVP policy still requires all three revocation fields NULL; unknown/partial stages still fail closed. Production login and writes share the same exact stage detector. Stage-selected read-only storage metadata includes Sessions_meetings for FK/history protection, while original mutation capabilities/column restrictions remain. Ambiguous bridge scope blocks potentially local destructive membership removal; it never grants session access. All existing ownership, approval, assigned-library, current-membership, credential and CSRF checks remain.

Default names/presence are pinned to the supplied report. Default bodies were not exported and are not claimed validated; existing inserts explicitly supply all defaulted columns and the store rejects implicit default use. Phase 7 flags remain false. See the [desktop comparison and Windows instructions](DESKTOP_SCHEMA_COMPATIBILITY.md); no scheduling/attendance authority follows from the bridge or Timeslots.
