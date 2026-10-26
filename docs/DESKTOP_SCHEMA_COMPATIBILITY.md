# Desktop database compatibility: 19-table bridge variant

**Subsequent Milestone 2:** this document records the merged PR #10 access-only release. The next [read-only session/plan implementation](PHASE7_MILESTONE2.md) supersedes its all-session-views-disabled statements while leaving this exact contract and the creation/attendance/settlement gates unchanged. No schema or historic record is modified.

26 October 2026 (Africa/Johannesburg). Implemented on fix-desktop-schema-access from merged main `68e6568` (PR #9). This change restores schema compatibility for existing role login/dashboard/CRUD behavior. It does not execute SQL migrations, modify live records/passwords, enable sessions/attendance/credits, or change the UI.

## Verified source and exact comparison

Source: uploaded schema-updated.json, exported `2026-10-26T12:30:16.307Z` (14:30:16.307 Johannesburg time); SHA-256 `20701180d69e1b98f313d21d05cacf71dbaa199bd2c8d59fa0fbbff0c0f50b70`. Metadata-only, SQL definitions omitted, definition-hash version 1, TIMETOCREDITDB, can_view_definition=1 at export time. No application records or connection secrets are in the contract.

| Structure | Historical baseline-v1 | Proposed session-mvp-v1 | Verified desktop-bridge-v1 |
| --- | --- | --- | --- |
| Tables | 17 | 20 | **19** |
| Columns | 82 | 130 | **90** |
| PK/index objects | 17 | 31 | **19** |
| Index-column rows | 17 | 43 | **19** |
| FK objects | 24 | 44 | **28** |
| FK column mappings | 24 | 49 | **28** |
| Check constraints / triggers | 0 / 0 | 10 / 0 | **0 / 0** |
| Columns with defaults | 0 assumed by old contract | 0 assumed by proposal | **5 named defaults** |

All 82 original columns remain, with unchanged schema/name/type/byte-length/nullability/identity/computed properties. All 17 original PK/index signatures and all 24 original FK definitions remain unchanged. The original four default definitions were already present in historical export evidence but omitted by the no-default contract assumption. The fifth default belongs to the new bridge note. Existing contracts remain byte-for-byte unchanged; this is a separate exact variant, not an edit to historical evidence.

The two additions are Sessions_meetings (6 columns) and Timeslots (2 columns), each with one identity PK/index. Four additional trusted NO ACTION FKs originate in Sessions_meetings. There is no Session_participants, no Session_participations, no Online_sessions.request_id, no Timeslots FK, no soft-revocation fields and no attendance/ledger structures. The 48 proposed session-MVP additional columns, 14 additional index objects, 20 additional FK objects and 10 checks are absent; the desktop instead has the two different tables/eight columns/four FKs. It is not a partial session-MVP migration.

## Every table and primary-key index

All tables use dbo. All 19 indexes are CLUSTERED, primary and unique, enabled, non-hypothetical, unfiltered, ascending, key ordinal 1, no included columns and not unique-constraint indexes. Exact index names and every exported attribute are pinned. No existing indexes are recreated.

| Table | Columns | PK column | Exact PK/index name | Versus baseline |
| --- | --- | --- | --- | --- |
| Cities | 2 | city_id | PK__Cities__031491A80C053991 | Retained |
| Itadmins | 3 | itadmin_id | PK__Itadmins__D31538E0C951C2C1 | Retained |
| Libraries | 6 | library_id | PK__Librarie__7A2F73CA51D1FB30 | Retained |
| Library_users | 2 | luid | PK__Library___5F77185B9443AD98 | Retained |
| Libraryusers_libraries | 5 | llid | PK__Libraryu__A13A85FA7B302B1B | Retained |
| Locations | 3 | location_id | PK__Location__771831EA8FD74275 | Retained |
| Online_sessions | 9 | session_id | PK__Online_s__69B13FDC9A0C9E70 | Retained |
| Operators | 3 | operator_id | PK__Operator__9D9A8901230B6EDA | Retained |
| Persons | 11 | person_id | PK__Persons__543848DF8C1ED726 | Retained |
| Service_categories | 3 | category_id | PK__Service___D54EE9B4D4FE1D50 | Retained |
| Service_requests | 7 | request_id | PK__Service___18D3B90F23BF280A | Retained |
| Services | 9 | service_id | PK__Services__3E0DB8AFBF71EAD8 | Retained |
| Sessions_meetings | 6 | sr_id | PK__Sessions__5C9E98B9D09F9017 | Additional |
| Statuses | 3 | status_id | PK__Statuses__3683B53170556A78 | Retained |
| Timeslots | 2 | slot_id | PK__Timeslot__971A01BBE7C3C559 | Additional |
| Transaction_types | 2 | ttid | PK__Transact__9CBAC4F867F25672 | Retained |
| Transactions | 7 | transaction_id | PK__Transact__85C600AFD140C14A | Retained |
| Volunteers | 2 | volunteer_id | PK__Voluntee__0FE766B15301A7A5 | Retained |
| Volunteers_libraries | 5 | vlid | PK__Voluntee__76271FF6A7BEEE5E | Retained |

## Every column

All columns have is_computed=false. The following records every exported type, byte length, precision/scale, nullability, identity and default presence. The JSON contract also pins exact schema/name, collation and default constraint name/null. All varchar columns use SQL_Latin1_General_CP1_CI_AS; int collations are NULL. Identity flags are verified; seed/increment values were not exported and are not invented. No column is created or altered by this compatibility release.

| Table.column | Type | Bytes | Precision/scale | Nullable | Identity | Default | Versus baseline |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Cities.city_id | int | 4 | 10/0 | NOT NULL | Yes | None | Retained structure |
| Cities.city_name | varchar(50) | 50 | 0/0 | NULL | No | None | Retained structure |
| Itadmins.itadmin_id | int | 4 | 10/0 | NOT NULL | Yes | None | Retained structure |
| Itadmins.person_id | int | 4 | 10/0 | NULL | No | None | Retained structure |
| Itadmins.library_id | int | 4 | 10/0 | NULL | No | None | Retained structure |
| Libraries.library_id | int | 4 | 10/0 | NOT NULL | Yes | None | Retained structure |
| Libraries.library_name | varchar(100) | 100 | 0/0 | NULL | No | None | Retained structure |
| Libraries.contact_no | varchar(10) | 10 | 0/0 | NULL | No | None | Retained structure |
| Libraries.location_id | int | 4 | 10/0 | NULL | No | None | Retained structure |
| Libraries.email | varchar(50) | 50 | 0/0 | NULL | No | None | Retained structure |
| Libraries.street | varchar(50) | 50 | 0/0 | NULL | No | None | Retained structure |
| Library_users.luid | int | 4 | 10/0 | NOT NULL | Yes | None | Retained structure |
| Library_users.person_id | int | 4 | 10/0 | NULL | No | None | Retained structure |
| Libraryusers_libraries.llid | int | 4 | 10/0 | NOT NULL | Yes | None | Retained structure |
| Libraryusers_libraries.luid | int | 4 | 10/0 | NULL | No | None | Retained structure |
| Libraryusers_libraries.library_id | int | 4 | 10/0 | NULL | No | None | Retained structure |
| Libraryusers_libraries.membership_no | varchar(10) | 10 | 0/0 | NULL | No | None | Retained structure |
| Libraryusers_libraries.credit_balance | int | 4 | 10/0 | NULL | No | None | Retained structure |
| Locations.location_id | int | 4 | 10/0 | NOT NULL | Yes | None | Retained structure |
| Locations.city_id | int | 4 | 10/0 | NULL | No | None | Retained structure |
| Locations.location_name | varchar(50) | 50 | 0/0 | NULL | No | None | Retained structure |
| Online_sessions.session_id | int | 4 | 10/0 | NOT NULL | Yes | None | Retained structure |
| Online_sessions.session_date | varchar(20) | 20 | 0/0 | NULL | No | None | Retained structure |
| Online_sessions.start_time | varchar(15) | 15 | 0/0 | NULL | No | None | Retained structure |
| Online_sessions.end_time | varchar(15) | 15 | 0/0 | NULL | No | None | Retained structure |
| Online_sessions.platform | varchar(200) | 200 | 0/0 | NULL | No | None | Retained structure |
| Online_sessions.join_link | varchar(1050) | 1050 | 0/0 | NULL | No | None | Retained structure |
| Online_sessions.session_title | varchar(150) | 150 | 0/0 | NULL | No | None | Retained structure |
| Online_sessions.note | varchar(300) | 300 | 0/0 | NULL | No | Named; see below | Retained structure |
| Online_sessions.status_id | int | 4 | 10/0 | NULL | No | Named; see below | Retained structure |
| Operators.operator_id | int | 4 | 10/0 | NOT NULL | Yes | None | Retained structure |
| Operators.person_id | int | 4 | 10/0 | NULL | No | None | Retained structure |
| Operators.library_id | int | 4 | 10/0 | NULL | No | None | Retained structure |
| Persons.person_id | int | 4 | 10/0 | NOT NULL | Yes | None | Retained structure |
| Persons.first_name | varchar(100) | 100 | 0/0 | NULL | No | None | Retained structure |
| Persons.last_name | varchar(100) | 100 | 0/0 | NULL | No | None | Retained structure |
| Persons.email | varchar(100) | 100 | 0/0 | NULL | No | None | Retained structure |
| Persons.username | varchar(50) | 50 | 0/0 | NULL | No | None | Retained structure |
| Persons.phone | varchar(15) | 15 | 0/0 | NULL | No | None | Retained structure |
| Persons.created_at | varchar(30) | 30 | 0/0 | NULL | No | None | Retained structure |
| Persons.location_id | int | 4 | 10/0 | NULL | No | None | Retained structure |
| Persons.street | varchar(50) | 50 | 0/0 | NULL | No | None | Retained structure |
| Persons.password | varchar(255) | 255 | 0/0 | NULL | No | None | Retained structure |
| Persons.role | varchar(30) | 30 | 0/0 | NULL | No | None | Retained structure |
| Service_categories.category_id | int | 4 | 10/0 | NOT NULL | Yes | None | Retained structure |
| Service_categories.category_name | varchar(155) | 155 | 0/0 | NULL | No | None | Retained structure |
| Service_categories.description | varchar(1050) | 1050 | 0/0 | NULL | No | None | Retained structure |
| Service_requests.request_id | int | 4 | 10/0 | NOT NULL | Yes | None | Retained structure |
| Service_requests.service_id | int | 4 | 10/0 | NULL | No | None | Retained structure |
| Service_requests.luid | int | 4 | 10/0 | NULL | No | None | Retained structure |
| Service_requests.request_reason | varchar(155) | 155 | 0/0 | NULL | No | None | Retained structure |
| Service_requests.request_date | varchar(15) | 15 | 0/0 | NULL | No | None | Retained structure |
| Service_requests.status_id | int | 4 | 10/0 | NULL | No | None | Retained structure |
| Service_requests.note | varchar(200) | 200 | 0/0 | NULL | No | Named; see below | Retained structure |
| Services.service_id | int | 4 | 10/0 | NOT NULL | Yes | None | Retained structure |
| Services.service_name | varchar(100) | 100 | 0/0 | NULL | No | None | Retained structure |
| Services.description | varchar(300) | 300 | 0/0 | NULL | No | None | Retained structure |
| Services.time_credit | int | 4 | 10/0 | NULL | No | None | Retained structure |
| Services.category_id | int | 4 | 10/0 | NULL | No | None | Retained structure |
| Services.status_id | int | 4 | 10/0 | NULL | No | None | Retained structure |
| Services.created_at | varchar(15) | 15 | 0/0 | NULL | No | None | Retained structure |
| Services.note | varchar(150) | 150 | 0/0 | NULL | No | Named; see below | Retained structure |
| Services.vlid | int | 4 | 10/0 | NULL | No | None | Retained structure |
| Sessions_meetings.sr_id | int | 4 | 10/0 | NOT NULL | Yes | None | Additional |
| Sessions_meetings.request_id | int | 4 | 10/0 | NULL | No | None | Additional |
| Sessions_meetings.service_id | int | 4 | 10/0 | NULL | No | None | Additional |
| Sessions_meetings.session_id | int | 4 | 10/0 | NULL | No | None | Additional |
| Sessions_meetings.status_id | int | 4 | 10/0 | NULL | No | None | Additional |
| Sessions_meetings.note | varchar(200) | 200 | 0/0 | NULL | No | Named; see below | Additional |
| Statuses.status_id | int | 4 | 10/0 | NOT NULL | Yes | None | Retained structure |
| Statuses.status_name | varchar(50) | 50 | 0/0 | NULL | No | None | Retained structure |
| Statuses.description | varchar(255) | 255 | 0/0 | NULL | No | None | Retained structure |
| Timeslots.slot_id | int | 4 | 10/0 | NOT NULL | Yes | None | Additional |
| Timeslots.timeslot | varchar(30) | 30 | 0/0 | NULL | No | None | Additional |
| Transaction_types.ttid | int | 4 | 10/0 | NOT NULL | Yes | None | Retained structure |
| Transaction_types.type_name | varchar(50) | 50 | 0/0 | NULL | No | None | Retained structure |
| Transactions.transaction_id | int | 4 | 10/0 | NOT NULL | Yes | None | Retained structure |
| Transactions.request_id | int | 4 | 10/0 | NULL | No | None | Retained structure |
| Transactions.credit_amount | int | 4 | 10/0 | NULL | No | None | Retained structure |
| Transactions.transaction_date | varchar(15) | 15 | 0/0 | NULL | No | None | Retained structure |
| Transactions.ttid | int | 4 | 10/0 | NULL | No | None | Retained structure |
| Transactions.operator_id | int | 4 | 10/0 | NULL | No | None | Retained structure |
| Transactions.status_id | int | 4 | 10/0 | NULL | No | None | Retained structure |
| Volunteers.volunteer_id | int | 4 | 10/0 | NOT NULL | Yes | None | Retained structure |
| Volunteers.person_id | int | 4 | 10/0 | NULL | No | None | Retained structure |
| Volunteers_libraries.vlid | int | 4 | 10/0 | NOT NULL | Yes | None | Retained structure |
| Volunteers_libraries.volunteer_id | int | 4 | 10/0 | NULL | No | None | Retained structure |
| Volunteers_libraries.library_id | int | 4 | 10/0 | NULL | No | None | Retained structure |
| Volunteers_libraries.membership_no | varchar(10) | 10 | 0/0 | NULL | No | None | Retained structure |
| Volunteers_libraries.credit_balance | int | 4 | 10/0 | NULL | No | None | Retained structure |

## Every foreign key

Every FK is single-column, ordinal 1, enabled and trusted, delete/update NO_ACTION. All source/target schemas, table/column names, constraint names, actions and flags are pinned exactly. The original 24 match the baseline; four bridge links are additional.

| Constraint | Source | Target | Versus baseline |
| --- | --- | --- | --- |
| fk_itadmins_libraries | dbo.Itadmins.library_id | dbo.Libraries.library_id | Retained |
| fk_itadmins_persons | dbo.Itadmins.person_id | dbo.Persons.person_id | Retained |
| fk_libraries_locations | dbo.Libraries.location_id | dbo.Locations.location_id | Retained |
| fk_library_users_persons | dbo.Library_users.person_id | dbo.Persons.person_id | Retained |
| fk_libraryusers_libraries_libraries | dbo.Libraryusers_libraries.library_id | dbo.Libraries.library_id | Retained |
| fk_libraryusers_libraries_users | dbo.Libraryusers_libraries.luid | dbo.Library_users.luid | Retained |
| fk_locations_cities | dbo.Locations.city_id | dbo.Cities.city_id | Retained |
| fk_online_sessions_statuses | dbo.Online_sessions.status_id | dbo.Statuses.status_id | Retained |
| fk_operators_libraries | dbo.Operators.library_id | dbo.Libraries.library_id | Retained |
| fk_operators_persons | dbo.Operators.person_id | dbo.Persons.person_id | Retained |
| fk_persons_locations | dbo.Persons.location_id | dbo.Locations.location_id | Retained |
| fk_service_requests_services | dbo.Service_requests.service_id | dbo.Services.service_id | Retained |
| fk_service_requests_statuses | dbo.Service_requests.status_id | dbo.Statuses.status_id | Retained |
| fk_service_requests_users | dbo.Service_requests.luid | dbo.Library_users.luid | Retained |
| fk_services_categories | dbo.Services.category_id | dbo.Service_categories.category_id | Retained |
| fk_services_statuses | dbo.Services.status_id | dbo.Statuses.status_id | Retained |
| fk_services_volunteers_libraries | dbo.Services.vlid | dbo.Volunteers_libraries.vlid | Retained |
| fk_sessions_meetings_requests | dbo.Sessions_meetings.request_id | dbo.Service_requests.request_id | Additional bridge FK |
| fk_sessions_meetings_services | dbo.Sessions_meetings.service_id | dbo.Services.service_id | Additional bridge FK |
| fk_sessions_meetings_sessions | dbo.Sessions_meetings.session_id | dbo.Online_sessions.session_id | Additional bridge FK |
| fk_sessions_meetings_statuses | dbo.Sessions_meetings.status_id | dbo.Statuses.status_id | Additional bridge FK |
| fk_transactions_operators | dbo.Transactions.operator_id | dbo.Operators.operator_id | Retained |
| fk_transactions_requests | dbo.Transactions.request_id | dbo.Service_requests.request_id | Retained |
| fk_transactions_statuses | dbo.Transactions.status_id | dbo.Statuses.status_id | Retained |
| fk_transactions_types | dbo.Transactions.ttid | dbo.Transaction_types.ttid | Retained |
| fk_volunteers_libraries_libraries | dbo.Volunteers_libraries.library_id | dbo.Libraries.library_id | Retained |
| fk_volunteers_libraries_volunteers | dbo.Volunteers_libraries.volunteer_id | dbo.Volunteers.volunteer_id | Retained |
| fk_volunteers_persons | dbo.Volunteers.person_id | dbo.Persons.person_id | Retained |

## Exact structural default constraints and safe use

| Column | Exact constraint name | Application behavior |
| --- | --- | --- |
| Online_sessions.note | DF__Online_ses__note__76969D2E | Read-only table; no application INSERT |
| Online_sessions.status_id | DF__Online_se__statu__778AC167 | Read-only table; no application INSERT |
| Service_requests.note | DF__Service_re__note__7B5B524B | Existing service/request INSERT supplies note explicitly (including NULL) |
| Services.note | DF__Services__note__6EF57B66 | Existing service/request INSERT supplies note explicitly (including NULL) |
| Sessions_meetings.note | DF__Sessions_m__note__01142BA1 | Read-only table; no application INSERT |

The report omits default SQL expressions/fingerprints. This contract validates exact **presence, column location and name**, not an unavailable expression body. It does not claim a numeric default status means Scheduled/Approved or infer a note literal. Those expressions stay untouched. To keep existing functionality independent of unknown defaults, the write store refuses an insert that would implicitly apply any default on its table. The supported service writer explicitly supplies note and resolved Pending status; the request writer explicitly supplies note=NULL and resolved Pending status. No session/bridge insert exists. UPDATE paths never use SQL DEFAULT. Future default-dependent behavior requires separate private expression/signature review; changing a body under the same name cannot be detected from this report.

## Runtime compatibility and authorization

- stage detection admits exactly the complete desktop snapshot alongside unchanged baseline-v1 and session-mvp-v1. Missing/extra/modified columns, dimensions/collations/default names/flags, indexes, FKs, checks/triggers or incomplete visibility fail closed. No learned/wildcard/count-only schema admission.
- Production identity/repository reads still validate fresh metadata within shared-lock read transactions. Existing writes remain SERIALIZABLE with the exclusive application lock and validate the stage before DML. Exact stage-selected column metadata is used for encoding/length guards and references.
- Explicit stage policies describe whether revocation columns exist. desktop-bridge-v1 has none, so no revoked_at_utc references are inserted into its SQL. Roles and actual library membership rows are still resolved on every request and inside writes; removing a membership denies its access while other libraries remain usable. session-mvp-v1 still enforces all three soft-revocation fields unconditionally. Unknown policies fail closed.
- Admin derives assignment from Itadmins; Librarian derives it from Operators (UI remains Librarian); Volunteer/Library User resolve their actual membership tables. Existing owner, approval, duplicate-request, exact-wallet, role, credential-HMAC, bcrypt, session and CSRF checks remain unchanged. No library/owner ID becomes trusted browser input.
- Stage-selected read-only storage metadata now includes Sessions_meetings and Timeslots. PK/FK reference protection can inspect the bridge instead of failing on an unknown table. All new tables stay outside the mutation capabilities, and new columns cannot silently become writable just because a contract recognizes them.
- Library User removal retains existing request-history protection and also checks bridge service scope. A bridge that names a different service/library from its request, or has unresolved service ownership, blocks potentially local destructive membership removal for review. This conservative history check does not grant session visibility or attendance.
- No Admin, Librarian, Volunteer or Library User UI asset/menu/submenu/layout/theme file changes. All Phase 7 flags remain immutable false, including Admin session reporting even though FK-path discovery can now see a bridge. No session-writing/joining/attendance/enrollment/posting endpoint is enabled.

## Current bridge: reuse and unresolved Phase 7 design

Reuse the existing Sessions_meetings rows, identity sr_id, and its four trusted FKs as the starting point for the next design review. Preserve Timeslots and its rows as an independent lookup with no assumed scheduling relationship. Do not add Online_sessions.request_id, recreate Session_participants or run the older source-specific migration. The migration caller rejects desktop-bridge-v1 before executing its batch. Both known live instances (SAVAGEZA\SQLEXPRESS and the older laptop) are also denied by the opt-in copy harness.

The bridge is **not yet sufficient to enable sessions**. Its five non-PK fields are nullable; it has no uniqueness constraint establishing one request/service/library per session. Independent request_id and service_id FKs do not prove `sm.service_id = r.service_id`. Multiple bridge rows can associate one session with different requests/services/libraries, and a trusted FK says nothing about NULL links. Neither schema nor metadata proves session outcomes or attendance.

Future managed authorization must verify the selected sr_id, matching request.service_id and bridge.service_id, non-NULL session/request/service, owning Services.vlid and current Volunteer person/role, the request's Library User and exact active local llid, and the Admin/Librarian assigned library. Freeze the exact llid/vlid/library/terms in a reviewed agreement/provenance model and guard against ambiguous competing bridge bindings. Do not pick an arbitrary bridge row or infer ownership from titles/notes. Preserve legacy rows and label unresolved links unavailable, not automatically repaired.

Typed date/start/end and lifecycle/revision controls, same-request/service consistency and immutable ownership, exact membership participation, own attendance interval claims, distinct-party corroboration and assigned-Librarian verification, plus append-only evidence remain future reviewed additions. Existing bridge rows/statuses and meeting link access prove none of these. Timeslots.slot_id has no FK and no start/end/time-zone semantics; it is not automatically a schedule source. No migration is proposed/executed by this access fix.

Existing balances and transactions stay unchanged. Starter-credit/funding, package pricing/fulfillment, account enrollment, completion evidence and settlement/reversal activation retain separate design/implementation/production approvals.

## Windows verification on SAVAGEZA\SQLEXPRESS

1. Check out this PR branch/commit locally and install existing dependencies with npm ci (no dependency changes). Preserve your existing .env and session secret; do not commit it. Configure Windows Authentication as before, using DB_SERVER=SAVAGEZA, DB_INSTANCE=SQLEXPRESS, DB_NAME=TIMETOCREDITDB and your installed ODBC driver/encryption settings. No SQL password or credential is added.
2. Run the offline checker against the actual attachment first, then the optional new read-only export:

```powershell
npm run check:db-stage -- schema-updated.json
# Expected: Recognized complete database stage: desktop-bridge-v1
npm run inspect-db -- --output schema-desktop-verify-2026-10-26.json
npm run check:db-stage -- schema-desktop-verify-2026-10-26.json
npm start
```

The export is metadata-only/read-only and refuses to overwrite an existing output file; choose another unused filename if needed. No migrations or record edits are needed to make this variant recognized. A mismatch requires reviewing the diagnostic, not changing passwords, deleting objects, suppressing validation or running old SQL.
3. Confirm /test-db, then log in with existing authorized accounts for all four roles. Verify dashboard/library identity, cross-role/cross-library denial and the unchanged navigation, reports, personal profile display and separate balances. Confirm sessions/attendance/history unavailable states remain. This is read-only verification: do not create/delete users, approve services/requests or change passwords against the live database for an automated smoke check.
4. Metadata recognition alone cannot prove existing account data consistency or bcrypt validity. If login still fails, inspect the safe server error/status and verify the person/role/library records locally without exporting password values or hashes. Preserve actual credentials and existing records; never reset passwords merely to bypass a schema failure.
5. Perform mutation/native driver/rollback tests only on a separately authorized disposable restored copy using the compatibility build. Do not invoke the old baseline-to-session-MVP copy migration against this 19-table source; its source contract is wrong. Future migration and financial tests need their own source-specific scripts/approvals.

## Validation and limits

The original attachment is accepted offline as desktop-bridge-v1 with zero differences against the new contract; its object totals and all supplied fields were verified before implementation. Historical contract files and SQL migration artifacts remain unchanged. Tests exercise the real production stage detector/read wrapper/identity repository with a simulated SQL transport and real Express/bcrypt/session/CSRF, plus all existing role regressions. These are not native SQL Server execution claims. No real desktop database connection is available in this cloud environment, and no DDL, data change, live password operation or credit transfer was performed.

The two inherited high-severity Azure Identity/MSAL dependency findings remain a separate remediation issue; no dependency/lockfile override is included.


### Recorded regression results

- `npm run check`, `git diff --check` and unchanged migration artifact verification passed.
- `npm test`: **330 passed, zero failed, 9 native SQL tests skipped**. `TEST_SCHEMA_STAGE=desktop-bridge-v1 npm test` also passed the same 330 tests with 9 skipped. These are two fixture configurations, not 660 distinct tests.
- All six existing Chromium suites passed: Admin read/report (2 viewport cases), Admin writes (2), sidebar (5), Librarian (5), Volunteer (5), Library User (5). Role/sidebar coverage includes 1440×900, 1366×600, 390×640, 320×568 and 844×390. Desktop Librarian and mobile Library User navigation screenshots were visually inspected.
- Browser fixtures used `TEST_SCHEMA_STAGE=desktop-bridge-v1` where backed by the transactional fixture; that environment variable is test-only and cannot select/override the production schema. Real production identity/read guards were additionally exercised by the new all-role HTTP tests with simulated SQL metadata/transport. No browser fixture is claimed as native SQL evidence.
- Fresh production audit still reports **two inherited high-severity Azure Identity/MSAL findings**; no dependency change was made.
- The supplied schema-updated.json passes the offline stage checker as desktop-bridge-v1 with zero differences. Live Windows/native ODBC behavior and actual account validity still require the local read-only verification steps above. No live database, password or balance was changed.
