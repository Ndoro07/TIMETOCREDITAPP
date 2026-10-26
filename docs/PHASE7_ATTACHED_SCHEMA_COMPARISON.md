# Attached metadata: complete historical-baseline comparison

25 October 2026 (Africa/Johannesburg). Read-only comparison of the file actually attached to this request; no database connection or migration execution. This is evidence for that attachment, not certification of the current laptop schema.

## Evidence identity and scope

- Uploaded filename: `schema-report.json`; requested filename: `schema-before-m1.json`.
- File length: 42,509 bytes. SHA-256: `2c85143ff5fc744363bc229421f10f9dcccac5f7315038fb3b207470942830e3`.
- Export timestamp: `2026-10-22T21:13:24.913Z` (22 October 2026, 23:13:24.913 Johannesburg time).
- Export context: TIMETOCREDITDB; can_view_definition=1 **at export time**.
- The file is byte-for-byte identical to the historical 22 October export already supplied. It contains 17 tables, 82 columns, 17 single-column PK indexes and 24 single-column FKs, zero checks and zero triggers.
- It does **not** contain Online_sessions.request_id, FK_OnlineSessions_Request or Session_participants. The newer reported 86-column/18-index/27-FK source therefore remains unverified. Neither its participant PK/columns nor its FK actions/trust can be inferred from this file.
- It **does** contain four default_definition fields with non-null values. Earlier documentation describing the historical export as having no defaults was incorrect. The original admin-schema.json omitted default metadata; baseline-v1 subsequently imposed has_default=0. This is a contract assumption requiring reviewed correction, not proof that those four defaults were added later.
- Identity seed/increment values and column collations are not supplied; they are not inferred from identity flags or SQL type names.
- Raw default definitions and literal contents are intentionally excluded from this document, the repository and PR description. The uploaded file itself is not committed.

## Summary: genuine object differences versus export-format gaps

| Area | Historical contract | Attachment | Finding |
| --- | --- | --- | --- |
| Tables | 17 | 17 | Exact same schema/table-name set. |
| Columns | 82 | 82 | Every contracted original schema/table/name/type/byte-length/nullability/identity/computed property matches; no added/missing/retyped column. |
| PKs/indexes | 17 | 17 | Every supplied name, key column/order, PK/unique/filter/included signature matches. The file supplies no additional index. |
| FKs | 24 | 24 | All names, source/target columns, ordinals, actions and enabled/trusted flags match exactly. |
| Defaults | baseline-v1 assumes zero | 4 definitions present | Real contradiction to the imposed no-default policy, already present in historical evidence. Constraint names are not supplied in this export. |
| Checks/triggers | 0/0 | 0/0 | Exact empty collections; no recorded active or disabled objects. |
| Column flag availability | has_default required | Missing on all 82 columns | 82 missing-field diagnostics, not 82 structural alterations. Presence is directly evident for the four raw default definitions; do not fabricate flags in JSON. |
| Index flag availability | is_disabled/is_hypothetical/is_unique_constraint required | Absent for all 17 indexes | 51 missing-field diagnostics, not 51 changed indexes. Refresh read-only metadata rather than weaken validation. |
| Additional dimensions | Some fields not contracted | precision/scale supplied | Recorded below as supplied metadata, not invented old-contract equality. |

The existing offline checker correctly still returns failure. Complete historical shape equality cannot satisfy newer required flags, and the four defaults contradict has_default=0. No runtime contract/admission/flag or SQL artifact is changed by this comparison.

## Every table, primary key and index

All entries use dbo. Every index listed is a unique single-column primary key, key ordinal 1, unfiltered, with no included columns. Every one matches all original index properties supplied in the file. Disabled/hypothetical/unique-constraint flags and storage/sort details are unavailable in this export; they are not asserted from counts.

| Table | Column count | PK column | Actual PK/index name | Comparison |
| --- | --- | --- | --- | --- |
| Cities | 2 | city_id | PK__Cities__031491A80C053991 | Match on supplied signature |
| Itadmins | 3 | itadmin_id | PK__Itadmins__D31538E0C951C2C1 | Match on supplied signature |
| Libraries | 6 | library_id | PK__Librarie__7A2F73CA51D1FB30 | Match on supplied signature |
| Library_users | 2 | luid | PK__Library___5F77185B9443AD98 | Match on supplied signature |
| Libraryusers_libraries | 5 | llid | PK__Libraryu__A13A85FA7B302B1B | Match on supplied signature |
| Locations | 3 | location_id | PK__Location__771831EA8FD74275 | Match on supplied signature |
| Online_sessions | 9 | session_id | PK__Online_s__69B13FDC9A0C9E70 | Match on supplied signature |
| Operators | 3 | operator_id | PK__Operator__9D9A8901230B6EDA | Match on supplied signature |
| Persons | 11 | person_id | PK__Persons__543848DF8C1ED726 | Match on supplied signature |
| Service_categories | 3 | category_id | PK__Service___D54EE9B4D4FE1D50 | Match on supplied signature |
| Service_requests | 7 | request_id | PK__Service___18D3B90F23BF280A | Match on supplied signature |
| Services | 9 | service_id | PK__Services__3E0DB8AFBF71EAD8 | Match on supplied signature |
| Statuses | 3 | status_id | PK__Statuses__3683B53170556A78 | Match on supplied signature |
| Transaction_types | 2 | ttid | PK__Transact__9CBAC4F867F25672 | Match on supplied signature |
| Transactions | 7 | transaction_id | PK__Transact__85C600AFD140C14A | Match on supplied signature |
| Volunteers | 2 | volunteer_id | PK__Voluntee__0FE766B15301A7A5 | Match on supplied signature |
| Volunteers_libraries | 5 | vlid | PK__Voluntee__76271FF6A7BEEE5E | Match on supplied signature |

## Every column

`NULL`/`NOT NULL`, identity and computed are actual supplied flags. All column structures below match both the original admin-schema.json properties and baseline-v1 properties **other than has_default**, which is missing from the old export and incorrectly assumed zero in baseline-v1. Precision/scale are supplied values; varchar byte length is the existing storage limit. “Present” describes default existence without disclosing its SQL or content.

| Table.column | SQL type | Bytes | Precision/scale | Nullable | Identity | Computed | Default definition |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Cities.city_id | int | 4 | 10/0 | NOT NULL | Yes | No | None recorded |
| Cities.city_name | varchar(50) | 50 | 0/0 | NULL | No | No | None recorded |
| Itadmins.itadmin_id | int | 4 | 10/0 | NOT NULL | Yes | No | None recorded |
| Itadmins.person_id | int | 4 | 10/0 | NULL | No | No | None recorded |
| Itadmins.library_id | int | 4 | 10/0 | NULL | No | No | None recorded |
| Libraries.library_id | int | 4 | 10/0 | NOT NULL | Yes | No | None recorded |
| Libraries.library_name | varchar(100) | 100 | 0/0 | NULL | No | No | None recorded |
| Libraries.contact_no | varchar(10) | 10 | 0/0 | NULL | No | No | None recorded |
| Libraries.location_id | int | 4 | 10/0 | NULL | No | No | None recorded |
| Libraries.email | varchar(50) | 50 | 0/0 | NULL | No | No | None recorded |
| Libraries.street | varchar(50) | 50 | 0/0 | NULL | No | No | None recorded |
| Library_users.luid | int | 4 | 10/0 | NOT NULL | Yes | No | None recorded |
| Library_users.person_id | int | 4 | 10/0 | NULL | No | No | None recorded |
| Libraryusers_libraries.llid | int | 4 | 10/0 | NOT NULL | Yes | No | None recorded |
| Libraryusers_libraries.luid | int | 4 | 10/0 | NULL | No | No | None recorded |
| Libraryusers_libraries.library_id | int | 4 | 10/0 | NULL | No | No | None recorded |
| Libraryusers_libraries.membership_no | varchar(10) | 10 | 0/0 | NULL | No | No | None recorded |
| Libraryusers_libraries.credit_balance | int | 4 | 10/0 | NULL | No | No | None recorded |
| Locations.location_id | int | 4 | 10/0 | NOT NULL | Yes | No | None recorded |
| Locations.city_id | int | 4 | 10/0 | NULL | No | No | None recorded |
| Locations.location_name | varchar(50) | 50 | 0/0 | NULL | No | No | None recorded |
| Online_sessions.session_id | int | 4 | 10/0 | NOT NULL | Yes | No | None recorded |
| Online_sessions.session_date | varchar(20) | 20 | 0/0 | NULL | No | No | None recorded |
| Online_sessions.start_time | varchar(15) | 15 | 0/0 | NULL | No | No | None recorded |
| Online_sessions.end_time | varchar(15) | 15 | 0/0 | NULL | No | No | None recorded |
| Online_sessions.platform | varchar(200) | 200 | 0/0 | NULL | No | No | None recorded |
| Online_sessions.join_link | varchar(1050) | 1050 | 0/0 | NULL | No | No | None recorded |
| Online_sessions.session_title | varchar(150) | 150 | 0/0 | NULL | No | No | None recorded |
| Online_sessions.note | varchar(300) | 300 | 0/0 | NULL | No | No | Present; content withheld |
| Online_sessions.status_id | int | 4 | 10/0 | NULL | No | No | Present; content withheld |
| Operators.operator_id | int | 4 | 10/0 | NOT NULL | Yes | No | None recorded |
| Operators.person_id | int | 4 | 10/0 | NULL | No | No | None recorded |
| Operators.library_id | int | 4 | 10/0 | NULL | No | No | None recorded |
| Persons.person_id | int | 4 | 10/0 | NOT NULL | Yes | No | None recorded |
| Persons.first_name | varchar(100) | 100 | 0/0 | NULL | No | No | None recorded |
| Persons.last_name | varchar(100) | 100 | 0/0 | NULL | No | No | None recorded |
| Persons.email | varchar(100) | 100 | 0/0 | NULL | No | No | None recorded |
| Persons.username | varchar(50) | 50 | 0/0 | NULL | No | No | None recorded |
| Persons.phone | varchar(15) | 15 | 0/0 | NULL | No | No | None recorded |
| Persons.created_at | varchar(30) | 30 | 0/0 | NULL | No | No | None recorded |
| Persons.location_id | int | 4 | 10/0 | NULL | No | No | None recorded |
| Persons.street | varchar(50) | 50 | 0/0 | NULL | No | No | None recorded |
| Persons.password | varchar(255) | 255 | 0/0 | NULL | No | No | None recorded |
| Persons.role | varchar(30) | 30 | 0/0 | NULL | No | No | None recorded |
| Service_categories.category_id | int | 4 | 10/0 | NOT NULL | Yes | No | None recorded |
| Service_categories.category_name | varchar(155) | 155 | 0/0 | NULL | No | No | None recorded |
| Service_categories.description | varchar(1050) | 1050 | 0/0 | NULL | No | No | None recorded |
| Service_requests.request_id | int | 4 | 10/0 | NOT NULL | Yes | No | None recorded |
| Service_requests.service_id | int | 4 | 10/0 | NULL | No | No | None recorded |
| Service_requests.luid | int | 4 | 10/0 | NULL | No | No | None recorded |
| Service_requests.request_reason | varchar(155) | 155 | 0/0 | NULL | No | No | None recorded |
| Service_requests.request_date | varchar(15) | 15 | 0/0 | NULL | No | No | None recorded |
| Service_requests.status_id | int | 4 | 10/0 | NULL | No | No | None recorded |
| Service_requests.note | varchar(200) | 200 | 0/0 | NULL | No | No | Present; content withheld |
| Services.service_id | int | 4 | 10/0 | NOT NULL | Yes | No | None recorded |
| Services.service_name | varchar(100) | 100 | 0/0 | NULL | No | No | None recorded |
| Services.description | varchar(300) | 300 | 0/0 | NULL | No | No | None recorded |
| Services.time_credit | int | 4 | 10/0 | NULL | No | No | None recorded |
| Services.category_id | int | 4 | 10/0 | NULL | No | No | None recorded |
| Services.status_id | int | 4 | 10/0 | NULL | No | No | None recorded |
| Services.created_at | varchar(15) | 15 | 0/0 | NULL | No | No | None recorded |
| Services.note | varchar(150) | 150 | 0/0 | NULL | No | No | Present; content withheld |
| Services.vlid | int | 4 | 10/0 | NULL | No | No | None recorded |
| Statuses.status_id | int | 4 | 10/0 | NOT NULL | Yes | No | None recorded |
| Statuses.status_name | varchar(50) | 50 | 0/0 | NULL | No | No | None recorded |
| Statuses.description | varchar(255) | 255 | 0/0 | NULL | No | No | None recorded |
| Transaction_types.ttid | int | 4 | 10/0 | NOT NULL | Yes | No | None recorded |
| Transaction_types.type_name | varchar(50) | 50 | 0/0 | NULL | No | No | None recorded |
| Transactions.transaction_id | int | 4 | 10/0 | NOT NULL | Yes | No | None recorded |
| Transactions.request_id | int | 4 | 10/0 | NULL | No | No | None recorded |
| Transactions.credit_amount | int | 4 | 10/0 | NULL | No | No | None recorded |
| Transactions.transaction_date | varchar(15) | 15 | 0/0 | NULL | No | No | None recorded |
| Transactions.ttid | int | 4 | 10/0 | NULL | No | No | None recorded |
| Transactions.operator_id | int | 4 | 10/0 | NULL | No | No | None recorded |
| Transactions.status_id | int | 4 | 10/0 | NULL | No | No | None recorded |
| Volunteers.volunteer_id | int | 4 | 10/0 | NOT NULL | Yes | No | None recorded |
| Volunteers.person_id | int | 4 | 10/0 | NULL | No | No | None recorded |
| Volunteers_libraries.vlid | int | 4 | 10/0 | NOT NULL | Yes | No | None recorded |
| Volunteers_libraries.volunteer_id | int | 4 | 10/0 | NULL | No | No | None recorded |
| Volunteers_libraries.library_id | int | 4 | 10/0 | NULL | No | No | None recorded |
| Volunteers_libraries.membership_no | varchar(10) | 10 | 0/0 | NULL | No | No | None recorded |
| Volunteers_libraries.credit_balance | int | 4 | 10/0 | NULL | No | No | None recorded |

## Every foreign key

All 24 supplied FKs below match baseline-v1 exactly: source/target schemas, tables, columns, ordinal 1, delete/update NO_ACTION, is_disabled=false and is_not_trusted=false. No extra request/session/participant FK is present. This verifies metadata flags at export time, not current row counts or historical ownership.

| Constraint name | Source | Target | Delete/update | Enabled/trusted |
| --- | --- | --- | --- | --- |
| fk_itadmins_libraries | dbo.Itadmins.library_id | dbo.Libraries.library_id | NO_ACTION / NO_ACTION | Yes / Yes |
| fk_itadmins_persons | dbo.Itadmins.person_id | dbo.Persons.person_id | NO_ACTION / NO_ACTION | Yes / Yes |
| fk_libraries_locations | dbo.Libraries.location_id | dbo.Locations.location_id | NO_ACTION / NO_ACTION | Yes / Yes |
| fk_library_users_persons | dbo.Library_users.person_id | dbo.Persons.person_id | NO_ACTION / NO_ACTION | Yes / Yes |
| fk_libraryusers_libraries_libraries | dbo.Libraryusers_libraries.library_id | dbo.Libraries.library_id | NO_ACTION / NO_ACTION | Yes / Yes |
| fk_libraryusers_libraries_users | dbo.Libraryusers_libraries.luid | dbo.Library_users.luid | NO_ACTION / NO_ACTION | Yes / Yes |
| fk_locations_cities | dbo.Locations.city_id | dbo.Cities.city_id | NO_ACTION / NO_ACTION | Yes / Yes |
| fk_online_sessions_statuses | dbo.Online_sessions.status_id | dbo.Statuses.status_id | NO_ACTION / NO_ACTION | Yes / Yes |
| fk_operators_libraries | dbo.Operators.library_id | dbo.Libraries.library_id | NO_ACTION / NO_ACTION | Yes / Yes |
| fk_operators_persons | dbo.Operators.person_id | dbo.Persons.person_id | NO_ACTION / NO_ACTION | Yes / Yes |
| fk_persons_locations | dbo.Persons.location_id | dbo.Locations.location_id | NO_ACTION / NO_ACTION | Yes / Yes |
| fk_service_requests_services | dbo.Service_requests.service_id | dbo.Services.service_id | NO_ACTION / NO_ACTION | Yes / Yes |
| fk_service_requests_statuses | dbo.Service_requests.status_id | dbo.Statuses.status_id | NO_ACTION / NO_ACTION | Yes / Yes |
| fk_service_requests_users | dbo.Service_requests.luid | dbo.Library_users.luid | NO_ACTION / NO_ACTION | Yes / Yes |
| fk_services_categories | dbo.Services.category_id | dbo.Service_categories.category_id | NO_ACTION / NO_ACTION | Yes / Yes |
| fk_services_statuses | dbo.Services.status_id | dbo.Statuses.status_id | NO_ACTION / NO_ACTION | Yes / Yes |
| fk_services_volunteers_libraries | dbo.Services.vlid | dbo.Volunteers_libraries.vlid | NO_ACTION / NO_ACTION | Yes / Yes |
| fk_transactions_operators | dbo.Transactions.operator_id | dbo.Operators.operator_id | NO_ACTION / NO_ACTION | Yes / Yes |
| fk_transactions_requests | dbo.Transactions.request_id | dbo.Service_requests.request_id | NO_ACTION / NO_ACTION | Yes / Yes |
| fk_transactions_statuses | dbo.Transactions.status_id | dbo.Statuses.status_id | NO_ACTION / NO_ACTION | Yes / Yes |
| fk_transactions_types | dbo.Transactions.ttid | dbo.Transaction_types.ttid | NO_ACTION / NO_ACTION | Yes / Yes |
| fk_volunteers_libraries_libraries | dbo.Volunteers_libraries.library_id | dbo.Libraries.library_id | NO_ACTION / NO_ACTION | Yes / Yes |
| fk_volunteers_libraries_volunteers | dbo.Volunteers_libraries.volunteer_id | dbo.Volunteers.volunteer_id | NO_ACTION / NO_ACTION | Yes / Yes |
| fk_volunteers_persons | dbo.Volunteers.person_id | dbo.Persons.person_id | NO_ACTION / NO_ACTION | Yes / Yes |

## Default constraints: confirmed presence, names unavailable

| Column | Attachment evidence | baseline-v1 policy | Safe conclusion |
| --- | --- | --- | --- |
| Online_sessions.note | Nonempty text-literal default; definition/content withheld | has_default=0 | Historical default was omitted by contract; preserve it pending reviewed signature support. |
| Online_sessions.status_id | Integer-literal default; literal/status meaning withheld | has_default=0 | Historical default exists; metadata has no Statuses records, so do not label its numeric ID Scheduled/Approved/etc. |
| Service_requests.note | Nonempty text-literal default; definition/content withheld | has_default=0 | Same preservation/review requirement. |
| Services.note | Nonempty text-literal default; definition/content withheld | has_default=0 | Same preservation/review requirement. |

The old export supplies definition presence but no default constraint names, signatures or standardized has_default flags. A newer metadata-only report can supply names/flags without sharing SQL bodies. Exact semantic/signature review must remain private and explicit; accepting every has_default=1 or removing defaults is not a safe fix. No raw literal is reproduced here and no existing reference record is read/changed.

## What can be reused versus what remains undecided

| Object / capability | Verified from this attachment | Recommendation |
| --- | --- | --- |
| Existing 17 tables, 82 original columns, 17 PK indexes and 24 FKs | Present, supplied original properties match | Preserve/reuse all; no schema rebuild or duplicate base objects. |
| Four default definitions | Present since historical export; names absent | Preserve; correct contract assumptions only through reviewed signatures and a fresh complete export. No default deletion. |
| Online_sessions.request_id / FK_OnlineSessions_Request | Absent from attached evidence, reported present in newer database | Reuse if the correct newer report confirms required types, actions and enabled/trusted FK; never duplicate/drop a pre-existing link. Cannot approve actual reuse from this file. |
| Session_participants and its two reported FKs | Absent from attached evidence | Preserve reported live objects/rows; inspect actual PK/nullability/dependencies before choosing additive extension versus separate managed representation. |
| Exact llid/vlid agreement ownership | Not provided by this attachment; not established by a person-level Luid alone | Remains necessary for new managed sessions; do not guess old memberships or combine library balances. |
| Manual attendance provenance and verification | No participant/evidence objects supplied here | Remains necessary: own claim, distinct-party corroboration, assigned-Librarian verification; link release or legacy row never proves attendance. |
| Package/account/ledger/settlement structures | Not present in this report and outside session-MVP reconciliation | Continue deferring; no grants, enrollment, backfill or posting. |

For the verified 82-column attachment alone, no existing request or participant structure is available to reuse. That does **not** establish that the current laptop lacks them, because the user reports a later 86-column database. Do not choose a migration source based on this older file.

## Minimum conditional migration/contract changes after evidence and plan review

1. Correct the historical no-default assumption in a separately reviewed contract/version using complete names/presence/signature evidence. Keep original evidence/contract history; never register an arbitrary unknown shape or coerce missing flags.
2. Obtain the actual newer source metadata. Define an exact source variant that captures every retained table, request FK, participant key/index/relationship and default, plus exact before/after manifests. Do not fill unseen participant IDs/types from assumptions.
3. If the reported request link is confirmed, remove only its duplicate **planned creation** from the source-specific proposal; preserve actual request_id and FK_OnlineSessions_Request. An agreement FK, typed schedule/provenance/revision fields, revocation fields and supporting keys/checks remain candidate additions only where actually absent.
4. Decide whether Session_participants can represent immutable exact llid and host vlid with legacy-safe conditional rules. If its Luid/PK requirements prevent host representation without rewriting old rows, preserve it as legacy and separately review a distinct managed participation representation. The exact new-table count cannot be finalized without its real definition. Agreement context and append-only attendance evidence are still required.
5. Preserve every pre-existing column/table/FK/index/default in both up and down plans. Down owns only approved new additions and must refuse managed data/revocation/dependencies. No broad IF NOT EXISTS, default removal, retrospective ownership tagging or migration execution.
6. Update all-role reference/authorization/table allowlists only in an approved compatibility implementation; verify current memberships, retained participant history and safe removal. Keep UI, menus, role mapping and all Phase 7 activation gates unchanged until separately reviewed.

## Remaining input and limits

The actual 86-column report is still required to complete the live-variation reuse decision. On Windows, choose the newer file that actually lists Online_sessions.request_id and Session_participants; if needed export read-only to a unique filename such as schema-before-m1-2026-10-25.json. Do not edit counts, add missing fields manually or change the database to match an old contract. Avoid sharing raw SQL/default definitions or application records.

This document completes every-object comparison for the attachment provided. It does not claim to have inspected the newer 86-column source, any live data, default reference semantics, Windows permissions or native migration execution. See [PHASE7_SCHEMA_RECONCILIATION.md](PHASE7_SCHEMA_RECONCILIATION.md) for the gated plan. No runtime, contract or migration artifact changed; Draft PR #9 remains unmerged.


### Validation for this documentation update

Every supplied column property contracted by the original admin-schema.json was compared programmatically, alongside every provided index property and all FK fields, before generating the sanitized inventory. Syntax/whitespace and unchanged migration-artifact checks passed. The full automated suite passed **284 tests, zero failures; 9 native SQL tests skipped**. A regression test specifically preserves recognition of historical default definitions while distinguishing absent newer metadata flags from actual object changes. No native/database test was executed; browser suites were not rerun because runtime/UI code is unchanged. No contract or migration was rewritten or enabled.
