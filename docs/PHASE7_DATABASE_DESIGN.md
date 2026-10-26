# Phase 7 database design: sessions, participation and time credits

**Current desktop scheduling review (26 October 2026):** the reviewed source is now desktop-bridge-v1 with Sessions_meetings and Timeslots, no Online_sessions.request_id or Session_participants. [Milestone 2](PHASE7_MILESTONE2.md) applies the user's safety fallback: scoped read-only sessions, plan validation and a source-specific managed scheduling proposal; creation stays disabled. That proposal supersedes the historical one-request-per-session migration approach below for this source. One educational session may link multiple approved requests for one service/library. No DDL, funding, attendance or settlement approval follows from these read-only capabilities.

**Status: staged database design. Milestone 1 compatibility/preparation is separately authorized; production migration and feature activation are not.**

Prepared 24 October 2026 (Africa/Johannesburg), from merged `main` at `0294e7f` (Phase 6), on `phase-7-sessions-credits`. This design originated in documentation-only PR #7, now merged. That PR contained no executable migration, DDL execution, live database connection, backfill, reference-data insertion, account enrollment, credit posting or application feature activation. The separately authorized Milestone 1 compatibility/preparation work is tracked below; later milestones still require their own approval. Approval of the design is a prerequisite to implementation; approving/merging a design PR alone is not permission to run a production migration or enable payments.

**Review refinement, 24 October 2026:** sections 4.0 and 9 separate the minimum educational-session schema from later package-certification, wallet and settlement structures, with five independently reviewable implementation milestones. Starter-credit/funding policy is **unresolved and blocks settlement activation**, including posting against an otherwise enrolled wallet. Session completion is educational evidence, not an automatic financial entitlement. Section 8.1 records the existing authorization queries that must change before membership revocation can be used. That design-review refinement authorized documentation changes only; subsequent Milestone 1 authorization is separate.

> Milestone 1 compatibility and proposed migration artifacts are tracked separately in [PHASE7_MILESTONE1.md](PHASE7_MILESTONE1.md). The original design PR was documentation-only; that implementation milestone still does not authorize production SQL execution or feature activation.

> **25 October 2026:** the original schema evidence below is historical. The user now reports an existing Online_sessions.request_id FK, Session_participants and defaults; the newer metadata is pending: the supplied attachment repeats the historical 82-column export. Attachment review also confirms four historical defaults that were incorrectly omitted by the no-default contract assumption. Do not apply the historical-source migration or assume all current sessions are unlinked. See the [read-only reconciliation plan](PHASE7_SCHEMA_RECONCILIATION.md). All new features remain disabled, with no new variant admitted.

## 1. Evidence and existing behavior

Reviewed sources:

- `backend/database/admin-schema.json`: actual supplied metadata exported **22 October 2026, 21:13:24.913 UTC**; 17 tables, 17 primary keys and 24 foreign keys. This describes the reviewed contract, not a fresh live inspection of the laptop.
- `backend/database/schema.js`, `backend/admin/write-store.js`, `backend/database/connection.js`, `backend/config/environment.js`.
- `backend/auth/authorization.js`, `credentials.js`, `statuses.js`, `profile-service.js`, `backend/middleware/access.js`, and the identity/authentication routes in `backend/app.js`.
- Admin read/report repositories and session-scope discovery; Phase 4–6 repositories, services and protected routes.
- `docs/ADMIN.md`, `LIBRARIAN.md`, `VOLUNTEER.md`, `LIBRARY_USER.md`, `AUTHORIZATION.md`, shared workspace assets and the existing tests.

| Verified structure | Consequence |
| --- | --- |
| `Online_sessions(session_id int IDENTITY PK, session_date varchar(20), start_time/end_time varchar(15), platform varchar(200), join_link varchar(1050), session_title varchar(150), note varchar(300), status_id int)` | All fields except the PK are nullable. The only FK targets Statuses. There is no request/service/library ownership or participation link. Old text dates are not reliable typed scheduling evidence. |
| `Service_requests(request_id int IDENTITY PK, service_id, luid, request_reason varchar(155), request_date varchar(15), status_id, note varchar(200))` | Request references a service and person-level Library User, not an exact library membership/account. Approval is not evidence of fulfillment, attendance or payment. |
| `Services.service_id → Services.vlid → Volunteers_libraries.vlid` | Identifies the current Volunteer membership/library. `time_credit int` is the offered amount; no frozen agreed price exists. |
| `Libraryusers_libraries(llid, luid, library_id, membership_no varchar(10), credit_balance int)` and `Volunteers_libraries(vlid, volunteer_id, library_id, membership_no, credit_balance int)` | Exact accounts are library-specific. Balances and relation columns are nullable; PKs do not prevent duplicate person/library registrations. There is no soft-revocation column. |
| `Transactions(transaction_id int IDENTITY PK, request_id, credit_amount int, transaction_date varchar(15), ttid, operator_id, status_id)` | Links only to request, Transaction_types, Operators and Statuses. No exact debit/credit accounts, paired entries, completion proof, posting timestamp, reversal or idempotency key. Existing values cannot establish personal ledger ownership or direction. |
| `Transaction_types(ttid, type_name varchar(50))`, `Statuses(status_id, status_name varchar(50), description)` | PKs are unique; names/semantics are not guaranteed unique by the contract. Metadata does not reveal actual reference values. Numeric IDs must never be assumed. |
| Current trusted FKs use `NO ACTION`; no active checks/triggers are part of the write contract | Preserve history and review every new constraint explicitly. Do not clean duplicates or add global uniqueness over unreviewed legacy data. |

Current authentication uses username/bcrypt, server-side sessions, per-request role/membership resolution, CSRF, session regeneration and an HMAC credential fingerprint. Preserve these mechanisms and the existing `Operators` table/internal role value; display **Librarian**. Existing services/requests remain governed by their existing roles. Request submission/approval currently transfers no credits. Personal ledger/session features are unavailable for valid schema reasons.

**Deployment hazards found:** the current write guard rejects additional PKs/FKs/columns and any active check/trigger. Adding this schema would block all existing writes until a reviewed compatibility release is deployed. Conversely, Admin `sessionScope()` can automatically discover a new trusted request-to-service path and start reporting sessions. Feature activation must therefore be explicit and implemented *before* any DDL. Do not merely add a FK while running the current application.

## 2. Proposed policy defaults requiring review

These are recommendations, not facts inferred from old records:

1. One approved request buys one agreed service package. It may have several educational sessions but can have **one settlement total**, permanently keyed by request. Do not charge each session separately.
2. The package amount is the positive whole-number `Services.time_credit` captured in an explicit new agreement, accepted by the requester. Use existing credit units without assuming an hour/minute conversion, floating-point values or duration-based billing. Confirm the business meaning of a credit before enabling posting.
3. The Library User's exact local membership loses `A`; the owning Volunteer's exact membership at the **same library** gains `A`. No cross-library transfer, overdraft, partial payment, arbitrary adjustment, starting grant or credit minting is included.
4. Approval, consent, opening a link, a scheduled end time and a browser assertion each transfer **zero** credits. Completion needs the evidence/certification workflow below; only the assigned Librarian posts an eligible settlement.
5. Initial participation is one requester plus the owning Volunteer. Group teaching involving several approved requests needs a separately reviewed session/request association and charging model; do not invent a many-to-many join now.
6. Normal posting requires active memberships and reconciled, non-null, nonnegative balances. A null/negative opening balance is held for review, never changed to zero. There is no fund reservation in this proposal: insufficient funds leave a completed request unpaid and visible in the settlement queue.
7. New managed workflows initially accept **new requests created by the reviewed Phase 7 writer only**. Legacy sessions/transactions stay unlinked; old approved requests remain usable under existing nonfinancial features but are not presumed unpaid or financially eligible. A legacy adoption/rebooking policy needs separate review.
8. A second person is required for refunds: assigned Admin authorizes a full reversal with a reason; an assigned Librarian executes it. No partial reversals, reversal-of-reversal or second settlement of the original request.

Confirm these choices, especially package pricing/units, legacy-request adoption, funding for low-balance users, attendance evidence, and refund permissions, at the relevant milestone review before its implementation. Whole-package pricing remains provisional; session-schema review is not approval of billing policy. No actor gains these new permissions in this PR.

## 3. Target ownership model

```mermaid
flowchart LR
  S[Online_sessions] -->|request_id| R[Service_requests]
  S -->|same request_id| A[Request_session_agreements]
  R --> V[Services]
  V --> VM[Volunteers_libraries]
  R --> U[Library_users]
  A -->|requester_llid| UM[Libraryusers_libraries]
  A -->|volunteer_vlid| VM
  A --> L[Libraries]
  S --> P[Session_participations]
  P --> E[Session_events]
  A --> CE[Request_completion_events]
  CE --> C[Request_completions]
  C --> T[Transactions: managed header]
  T --> J[Credit_ledger_entries]
  J --> AC[Credit_accounts]
  AC --> UM
  AC --> VM
```

Arrows identify relationships, not automatic permissions. The agreement freezes exact requester membership, Volunteer membership, service, library, price and accepted terms. Every operation verifies these against the request and current role records. Existing data never acquires ownership because its title, note, date, amount or type name resembles a new record.

## 4. Exact proposed schema changes

All objects use `dbo`, explicit named constraints/indexes and `NO ACTION` FKs. New PKs are SQL `int IDENTITY` unless specified; actor references target `Persons.person_id`. `NN` means NOT NULL, `NULL` means nullable. New audit times use `datetime2(3)` UTC. New free-text reasons use bounded Unicode types. IDs, money-like credits and timestamps are server-derived/validated, never authoritative browser claims.

No existing column is renamed, dropped, retyped or rewritten. Conditional compatibility checks must use explicit null tests/total `CASE` expressions: **SQL CHECK accepts UNKNOWN**, so a partial managed row must not bypass validation through NULL. Legacy rows with all new columns NULL continue to validate, including old null/negative/unknown values in legacy columns. No default populates managed ownership or payment fields on old rows.

### 4.0 Minimum viable session schema versus full settlement schema

The following is a dependency split of the **same proposed model**, not an alternative with weaker checks. The full column definitions in 4.1–4.4 still apply to each selected stage. No financial table is needed merely to schedule, join, verify attendance or report an educational session.

| Reviewable schema stage | Existing-table changes | New tables | What it enables / excludes |
| --- | --- | --- | --- |
| **Educational-session MVP (milestones 2–3)** | Service_requests provenance pair; Online_sessions request/version/typed schedule/host-action/revision columns; all three revocation columns on each membership table; associated candidate keys, FKs, checks and indexes in 4.3 | **3:** Request_session_agreements, Session_participations, Session_events | Exact request/service/Volunteer/requester/library binding, explicit accepted terms, scheduling and controlled links, auditable manual attendance and explicit **session** completion/reporting. No wallet enrollment, transaction changes, balance writes or payment eligibility merely from Completed. |
| **Package-certification extension (separate milestone-3 review)** | No further existing business columns; certificate keys/FKs and controlled procedures | **2:** Request_completion_events, Request_completions | Immutable whole-package delivery/acceptance/assigned-Librarian certificate and sealed evidence set. Needed before settlement; not needed to record one session's verified attendance. Can be deferred while educational-session MVP runs. No financial effects. |
| **Account readiness (milestone 4)** | Same-library account candidate keys; balance-column permission controls; no new balance columns | **2:** Credit_accounts, Credit_account_events | Separately approved exact-wallet opening acknowledgment, reconciliation and audited freeze/unfreeze. Neither enrollment nor an opening balance funds an account or permits posting. |
| **Settlement/reversals (milestone 5)** | Transactions additions in 4.1, completion/context/source FKs, permanent uniqueness and ledger indexes | **2:** Credit_ledger_entries, Credit_reversal_authorizations | Atomic two-leg transfers, durable receipts, duplicate prevention and authorized full compensating reversal. Requires both package-certification tables and account tables, approved pricing/funding policy and separate live-posting authorization. |

The full target remains **nine new tables**: three session-core, two package-proof, two account-control and two settlement/reversal tables. The session MVP does not discard its agreement or event audit to reduce table count: exact membership bindings, accepted context, evidence provenance and append-only decisions are essential safety structures. Request_session_agreements retains its proposed positive price snapshot and policy version, but acceptance cannot be enabled until the milestone review approves the displayed provisional terms/credit-unit meaning; terms must clearly state that no transfer occurs in the session-only pilot. Funding may remain undecided during that nonfinancial pilot. Existing agreements cannot later be silently repriced or treated as consent to a different charging model.

Only session-related Statuses initialization and session/agreement/event procedures belong to the session slice, and initialization still requires separate approval. `Posted`, PHASE7 transaction types, wallet/ledger procedures and financial grants belong to later slices. Candidate keys used only by deferred objects are deferred with them. The same-library/request/service provenance constraints needed by the agreement are retained from the outset. A milestone-2 pilot may schedule and release links but must keep attendance/completion unavailable until milestone 3 is accepted; it must never infer attendance from the smaller installed feature set.

The compatibility manifest must describe each **complete approved stage**, including prerequisites, exact constraints/procedures and grants: baseline → session-core; session-core → package-proof and/or accounts; settlement requires both package-proof and accounts. If accounts precede package-proof, that complete variant needs its own explicitly reviewed manifest; this is not permission to accept arbitrary table subsets. Partial/unrecognized combinations fail closed. The old/new two-shape compatibility rule applies to each individual migration boundary rather than accepting only the final nine-table shape. All-role revocation enforcement is a mandatory prerequisite to the first stage containing its columns, even if every new feature flag is off.

### 4.1 Existing tables: nullable additions

| Table | Added columns | Purpose and managed-row requirements |
| --- | --- | --- |
| `Service_requests` | `phase7_version tinyint NULL`, `created_at_utc datetime2(3) NULL` | Version 1 + timestamp are written together only for genuinely new requests made by the reviewed writer. Old rows remain NULL. This establishes provenance without guessing from varchar dates, IDs or old payments. Keep existing `request_date` as a date-only compatibility projection for new rows. |
| `Online_sessions` | `request_id int NULL`; `phase7_version tinyint NULL`; `starts_at datetimeoffset(0) NULL`, `ends_at datetimeoffset(0) NULL`; `host_started_at_utc datetime2(3) NULL`, `host_ended_at_utc datetime2(3) NULL`; `revision int NULL` | FKs from `request_id` to Service_requests **and** the agreement's request PK. Version 1 requires request, typed schedule, positive revision and existing required title/platform/link/status fields. End > start. Host action timestamps are recorded actions, not provider attendance proof. Legacy new fields stay NULL. Existing varchar date/time fields can be mirrored on new rows only. |
| `Libraryusers_libraries` | `revoked_at_utc datetime2(3) NULL`, `revoked_by_person_id int NULL`, `revocation_reason nvarchar(500) NULL` | All three absent or all present, nonblank reason; actor FK. Retain referenced membership/account records while denying active access. Current rows initially remain active through NULL, without a data UPDATE. |
| `Volunteers_libraries` | Same three revocation columns and actor FK | Same policy; retain the exact earning account and service/session history. No reassignment of an existing membership to another person/library. |
| `Transactions` | `phase7_version tinyint NULL`; `library_id int NULL`; `requester_llid int NULL`; `volunteer_vlid int NULL`; `completion_id int NULL`; `operation_kind varchar(12) NULL`; `posted_at_utc datetime2(3) NULL`; `posted_by_person_id int NULL`; `idempotency_key uniqueidentifier NULL`; `reverses_transaction_id int NULL`; `reversal_authorization_id int NULL` | Legacy new fields stay NULL. Every version-1 row is a committed `SETTLEMENT` or `REVERSAL` header with complete context, positive existing `credit_amount`, existing request/type/operator/status fields, exact completion/party FKs and real posting metadata. Settlement has no reversal fields; reversal requires both source and authorization. Existing `transaction_date` is a date-only projection of posting UTC. |

`Services` needs supporting indexes only, not new columns. `Persons`, `Operators`, `Itadmins`, `Libraries`, locations/categories and other existing tables need no schema change. Membership revocation requires future identity/list/action queries across **all roles** to check active status; do not add columns and leave old authentication reading revoked rows as valid. Existing referenced membership removal stays protective; Admin gets an explicit scoped deactivation action retaining history. Zero-balance/unreferenced removal can remain available under existing safe rules. Deactivation retains a nonzero balance; it does not zero or transfer funds. A later authorized registration uses a new membership ID/number and a known-zero account; it does not clear the old revocation, inherit its balance or restore access to the old bound session/ledger account. Update registration duplicate checks to distinguish active from retained revoked rows, while reserving all historical membership numbers. No automatic reactivation or account transfer is proposed.

### 4.2 Nine new tables

**1. `Request_session_agreements`**

- `request_id int NN PK` (FK to Service_requests), `phase7_version tinyint NN` constrained to 1.
- `service_id int NN`, `library_id int NN`, `requester_llid int NN`, `volunteer_vlid int NN`, with the context FKs below.
- `credit_amount int NN` (> 0), `terms_snapshot nvarchar(1000) NN`, `policy_version smallint NN` (> 0).
- `quoted_at_utc datetime2(3) NN`, `quoted_by_person_id int NN` (Persons FK).
- `accepted_at_utc datetime2(3) NULL`, `accepted_by_person_id int NULL` (Persons FK), together absent/present.
- `revision int NN` (positive, initial 1).

The owning Volunteer proposes server-derived current terms/amount after request/service approval; the exact requester explicitly accepts. Terms/context/price are immutable once created; acceptance is a one-time compare-and-set with a revision. The proposal is a new agreement at its actual creation time, never a reconstructed historical price. Declining leaves it unaccepted and prevents scheduling/posting; no silent request cancellation or price override. New terms on a different request require an explicitly permitted booking workflow.

**2. `Session_participations`**

- `participation_id int IDENTITY PK`, `session_id int NN` (Online_sessions FK).
- `llid int NULL` (Libraryusers_libraries FK), `vlid int NULL` (Volunteers_libraries FK), **exactly one non-null**.
- `added_at_utc datetime2(3) NN`.
- Unique filtered `(session_id, llid)` when llid is non-null and `(session_id, vlid)` when vlid is non-null.

Initially only the agreement's requester and owning Volunteer may be registered. This records eligibility/identity, **not attendance**. No editable `attended=true` flag or guessed participant account exists.

**3. `Session_events`**

- `event_id int IDENTITY PK`, `session_id int NN` FK, `participation_id int NULL` FK.
- `event_code varchar(32) NN`, `actor_person_id int NN` FK, `actor_role_at_event varchar(30) NN` snapshot, `recorded_at_utc datetime2(3) NN`, `session_revision int NN` (> 0).
- `observed_start_at_utc datetime2(3) NULL`, `observed_end_at_utc datetime2(3) NULL`, both absent or valid start < end.
- `reference_event_id int NULL` self-FK; `evidence_source varchar(24) NN`; `evidence_reference nvarchar(200) NULL`; `reason nvarchar(500) NULL`.

Allowlisted event codes: `SCHEDULE_CREATED`, `SCHEDULE_CHANGED`, `HOST_STARTED`, `HOST_ENDED`, `SESSION_CANCELLED`, `LINK_RELEASED`, `ATTENDANCE_CLAIMED`, `ATTENDANCE_CORROBORATED`, `ATTENDANCE_VERIFIED`, `ATTENDANCE_REJECTED`, `ATTENDANCE_DISPUTED`, `SESSION_COMPLETED`. Evidence sources initially `APPLICATION_ACTION`, `MANUAL_ATTESTATION`, `MANUAL_REVIEW`; no unverified provider/webhook source. Reasons required for cancellation/rejection/dispute/correction. Events are append-only. Procedures verify the referenced participation/event belongs to the same session and validate actor/action. Do not log raw meeting links, credentials, cookies or unnecessary personal information.

**4. `Request_completion_events`**

- `completion_event_id int IDENTITY PK`, `request_id int NN` FK to the agreement.
- `event_code varchar(32) NN`: `VOLUNTEER_DELIVERED`, `LEARNER_ACCEPTED`, `LEARNER_DISPUTED`, `CLAIM_WITHDRAWN`.
- `actor_person_id int NN` FK, `recorded_at_utc datetime2(3) NN`, `reference_event_id int NULL` self-FK.
- `manifest_hash binary(32) NN`, `policy_version smallint NN`, `reason nvarchar(500) NULL` (required for dispute/withdrawal).

Append-only package attestations. Acceptance references the provider's particular claim and the same server-generated evidence manifest. A pre-certification withdrawal invalidates the referenced claim; a later claim needs fresh acceptance. A post-certification dispute is a case hold, not permission to rewrite proof or automatically debit/refund. Initial scope provides no administrative override that posts an unpaid disputed request; resolution beyond a full authorized reversal needs separate policy review.

**5. `Request_completions`**

- `completion_id int IDENTITY PK`, `request_id int NN UNIQUE` FK to agreement.
- `volunteer_claim_event_id int NN`, `learner_accept_event_id int NN` FKs to completion events.
- `manifest_hash binary(32) NN`, `policy_version smallint NN`.
- `certified_by_operator_id int NN` FK to Operators, `certified_by_person_id int NN` FK to Persons, `certified_at_utc datetime2(3) NN`.

One immutable Librarian certificate after matching package attestations and verified session evidence. Procedures verify referenced claims, people, request and library match. Certification seals the request's session set: no later sessions, schedule changes or attendance rewrites. Later disputes remain append-only and block an unpaid posting or trigger review of an already posted transfer.

**6. `Credit_accounts`**

- `account_id int IDENTITY PK`, `library_id int NN` FK to Libraries.
- `llid int NULL`, `vlid int NULL`, exactly one non-null, with same-library membership FKs.
- `opening_balance int NN` (>= 0), `opened_at_utc datetime2(3) NN`, `opened_by_person_id int NN` FK, `opening_reason nvarchar(500) NN` (nonblank).
- `is_frozen bit NN` (initial 0), `row_version rowversion`.
- Unique filtered llid and vlid individually when non-null; a membership can have only one account.

Bind each exact wallet permanently. Opening balance is a separately approved acknowledgment of its existing recorded balance, not inferred transaction history or a newly earned credit. Context/opening fields are immutable. Freeze state changes only together with an account event. Current balances remain in the two original membership tables for UI compatibility, controlled as reconciled caches.

**7. `Credit_account_events`**

- `account_event_id int IDENTITY PK`, `account_id int NN` FK.
- `event_code varchar(16) NN` (`FREEZE`, `UNFREEZE`), `actor_person_id int NN` FK, `recorded_at_utc datetime2(3) NN`.
- `reference_event_id int NULL` self-FK, `reason nvarchar(500) NN` (nonblank), `evidence_reference nvarchar(200) NULL`.

Append-only freeze/unfreeze audit. An unfreeze references the latest applicable freeze, requires assigned Admin review and successful reconciliation, and never changes the opening balance or patches the cache to hide a discrepancy.

**8. `Credit_ledger_entries`**

- `entry_id int IDENTITY PK`, `transaction_id int NN` FK, `account_id int NN` FK, `library_id int NN`.
- `entry_side char(1) NN` (`D` or `C`), `signed_amount int NN` (nonzero, within -2147483647…2147483647).
- `balance_before int NN`, `balance_after int NN`, both >= 0.
- Unique `(transaction_id, account_id)` and `(transaction_id, entry_side)`; same-library composite FKs below.
- Row check: D has a negative delta, C a positive delta, and `CAST(balance_before AS bigint) + signed_amount = balance_after` within existing SQL int bounds.

Immutable wallet postings: **D means credits spent/decreased; C means credits received/increased**. These labels describe wallet direction, not a general-purpose financial accounting chart. Exactly two opposite entries per managed header are mandatory. A row CHECK/unique index alone cannot enforce cross-row cardinality/zero sum in SQL Server; the controlled atomic posting procedure and DML permissions must enforce the complete invariant.

**9. `Credit_reversal_authorizations`**

- `authorization_id int IDENTITY PK`, `transaction_id int NN` FK to the original managed Transactions settlement.
- `authorized_by_person_id int NN` FK (assigned Admin), `authorized_at_utc datetime2(3) NN`, `expires_at_utc datetime2(3) NN` (> authorized time; proposed validity 24 hours).
- `reason nvarchar(500) NN` (nonblank).

Immutable full-refund approval. Multiple approvals/renewals may be recorded, but one original settlement can have at most one posted reversal. No authorization for an old unclassified transaction, a reversal itself or a different library. Recheck the authorizer's current Admin assignment and expiry at execution.

### 4.3 Required keys, constraints and indexes

Besides each listed PK/FK/check/unique, propose these named, reviewed supporting objects:

| Object | Constraint/index purpose |
| --- | --- |
| Libraryusers_libraries `(llid, library_id)` and Volunteers_libraries `(vlid, library_id)` unique candidate indexes | IDs already have PK uniqueness; this adds no global person/library uniqueness and requires no deduplication. Agreement/account composite FKs ensure the exact wallets belong to their frozen library and prevent moving a referenced membership between libraries. |
| Service_requests `(request_id, phase7_version)` and `(request_id, service_id)` unique candidate indexes | Agreement FKs `(request_id, phase7_version)` and `(request_id, service_id)` enforce known version-1 request provenance and the exact requested service. |
| Services `(service_id, vlid)` unique candidate index | Agreement `(service_id, volunteer_vlid)` FK freezes the service's owning membership; an in-place owner switch cannot silently retarget payment. |
| Agreement `(request_id, requester_llid, volunteer_vlid, library_id, credit_amount)` unique candidate index | Transactions has a matching composite FK for managed context/price. Separate requester/library and Volunteer/library FKs bind both parties to the same library. |
| Request_completions `(completion_id, request_id)` unique candidate index | Transactions `(completion_id, request_id)` FK prevents mixing a completion certificate with a different request. |
| Transactions `(transaction_id, library_id)` and Credit_accounts `(account_id, library_id)` unique candidate indexes | Both matching ledger-entry FKs enforce one library per header/account pair. |
| Managed Transactions filtered unique `idempotency_key`; filtered unique request_id for SETTLEMENT; filtered unique reverses_transaction_id for REVERSAL; filtered unique reversal_authorization_id when present | Block replay, double settlement and double refund. The settlement/request key remains reserved even after reversal. Legacy rows are excluded through NULL phase7_version. |
| Transactions reversal/source/authorization FKs; header library/member/completion/person FKs | Preserve audit subjects. Procedures additionally check authorization targets this exact original settlement and that original entries/amount/parties match. |
| Index Online_sessions `(request_id, starts_at, session_id)` for managed linked rows; participation `(session_id, participation_id)`; events `(session_id, event_id)` and `(participation_id, event_id)`; completion events `(request_id, completion_event_id)`; ledger `(account_id, transaction_id, entry_id)`; authorizations `(transaction_id, authorization_id)` | Support scoped schedules, evidence/history, completion verification and reconciliation without unscoped scans. |

Do not create global unique indexes on existing normalized status/type names or person/library pairs without a separate legacy-data review. All new FKs must be enabled/trusted (`WITH CHECK` in a later reviewed migration), never `NOCHECK` or cascading deletion. Newly managed contexts cannot be rebound, deleted or downgraded to NULL/legacy mode after insertion. Procedures/least-privilege grants enforce immutability; changing a committed context is not a supported edit.

SQL object names, all constraint definitions and ordered/index/filter metadata must be captured in the *future* versioned schema manifest. This design specifies their intent and columns; SQL implementation and execution plans still require review/testing before any production DDL.

### 4.4 Reference data and programmable objects

No existing Statuses/Transaction_types row is renamed, deleted or reinterpreted. On a restored copy, inspect actual values first. Proposed session names are `Scheduled`, `Live`, `Awaiting review`, `Completed`, `Cancelled`; managed posting uses `Posted`. Proposed distinct new transaction type names are `PHASE7_SETTLEMENT` and `PHASE7_REVERSAL`. Resolve unique normalized names to real IDs. Any missing rows require an **explicitly approved, recorded insert-only initialization step**; ambiguity stops rollout. Migration approval must distinguish this from DDL and opening-balance enrollment.

Plan controlled procedures for agreement proposal/acceptance, session create/update/start/end/cancel, link release, attendance claim/corroboration/certification, completion claim/acceptance/certification, account enrollment/freeze/unfreeze, settlement, reversal authorization and reversal posting. They run inside the caller-owned SQL transaction and reject an absent transaction/required application lock. No procedure silently commits an outer transaction. Cross-row scope, event references, latest-claim/manifest and two-leg invariants are verified inside SQL, not only in JavaScript.

The application Windows principal needs SELECT plus approved EXECUTE permissions; deny direct DML on new journal/evidence tables and direct balance-column UPDATE. Use reviewed module signing/ownership permissions for procedures. Preserve existing necessary account/reference CRUD through restricted capabilities. A shared database principal is a trusted application tier, not proof of an HTTP identity: the backend must supply actor IDs from its verified session and SQL must recheck their current role/scope. Financial activation requires a dedicated least-privilege Windows application principal, not sysadmin/db_owner; verify that on the restored copy. This preserves Windows Authentication rather than introducing SQL passwords. A SQL sysadmin can bypass database permissions; append-only policy is not a claim of tamper-proof storage. Retain backups and restricted operational audit records.

## 5. Session scheduling, joining and truthful attendance

1. An owning Volunteer chooses an actually Approved request/service. Verify one active requester membership and the correct active Volunteer membership in the same library. Only a new version-1 request can enter this initial managed workflow; no legacy transaction may already reference it.
2. Propose the agreement from actual service/context/price and capture its terms. The requester sees exact library/credits and accepts explicitly. No credit changes or meeting row are created merely by accepting terms.
3. Schedule only after acceptance. Validate title/platform/link limits, a real date and typed instants. Display/validate scheduling in **Africa/Johannesburg** (`South Africa Standard Time` for SQL Server's Windows zone mapping, checked in preflight), never the cloud host timezone. Proposed default: start 10:00–18:00 inclusive, end later on the same local day; no additional end-hour cutoff is inferred. Confirm this rule before implementation. New rows mirror short ISO date/time strings for compatibility; old strings are untouched.
4. Use explicit lifecycle transitions: Scheduled → Live → Awaiting review → Completed, or Scheduled/Live → Cancelled with a reason. Clock passage does not perform a transition. Host start/end actions record their source accurately; they do not prove provider presence. Revision compare-and-set plus a same-transaction event protects schedule/status edits. Completed/cancelled history is not overwritten; rescheduling uses supported pending changes/new cancelled replacement records before completion certification.
5. Eligible requester/host link access requires current role, exact active membership, approved request/service, accepted agreement and an appropriate Scheduled/Live access window. Proposed learner window: 15 minutes before scheduled start through scheduled end, checked server-side. Other roles' reports do not reveal meeting links. Validate HTTPS links, reject unsafe schemes, do not fetch external links server-side, and use no-referrer/noopener browser navigation. Link rotation/revocation cannot retract a URL already disclosed; the host/provider must control the actual meeting room.
6. `LINK_RELEASED` records that the app supplied a URL. It is not proof the browser opened the meeting or the person attended. Use POST + CSRF, bounded rate limiting and server-derived event/actor context; do not log the URL itself.
7. Initial actual-attendance evidence is explicit, authenticated manual attestation: each participant claims their own observed interval; the other party corroborates the particular claim. An assigned Librarian reviews consistent, positive overlapping intervals/evidence after the host ended the session. Claims, corroboration, rejection/dispute and verification remain separately recorded. Self-corroboration, another requester's claim, impossible/future/reversed intervals and cross-session references fail.
8. Label the evidence **manually verified attendance**, not provider-confirmed attendance. Provider APIs/webhooks are out of initial scope and would require signature, identity and replay review. No duration or outcome is fabricated from scheduling/link events.
9. Session Completed requires recorded verification for both expected participants and no outstanding dispute. Report distinct verified participants, their reviewed intervals and recorded outcomes, separately from link-release counts and pending claims. My Joined Sessions counts verified participation; a separate clearly labelled attempt/claim section may show the user's own unverified actions.

Session mutating actions record an event atomically; state-bearing changes increment revision. Link-release events may record the current revision without changing lifecycle. Cross-session references are rejected. No new session or evidence rewrite is permitted after its request is sealed by a completion certificate. Post-certification disputes remain append-only case records.

### 5.1 Manual attendance: responsibilities and decision record

| Step | Authorized recorder | Required evidence and limits |
| --- | --- | --- |
| Own attendance claim | Exact requesting Library User and owning Volunteer, each for their own participation | Each records their actual observed start/end interval after the session has ended. Backend derives actor, exact membership, session and revision. Scheduled times and host actions are context, not substituted observed attendance. A person cannot submit the other party's claim. |
| Corroboration | The other participant in that same request/session | Learner corroborates the Volunteer's particular claim; Volunteer corroborates the learner's. Each references the exact claim/revision and confirms the observed interval or disputes it with a reason. No self-corroboration or anonymous/browser-only confirmation. |
| Review | Current assigned Librarian from Operators | Verify current exact parties and active library memberships, approved request/service and accepted agreement, host end action, matching session/revision, each own claim and distinct-party corroboration, plausible positive overlapping intervals with no future/reversed timestamps, and no unresolved contradiction/dispute. Review recorded notes/evidence as manual statements; do not claim independent provider proof. Missing evidence, suspicious intervals or identity/context drift means reject/hold with a recorded reason, never guess. |
| Verify and complete session | That assigned Librarian through the protected transaction | Record a verification decision for each expected participant referencing the reviewed claims/corroboration; SESSION_COMPLETED only after both are verified and disputes are absent. Store actor/time/evidence source/references. No direct editable attendance checkbox, automatic completion job or Admin/Volunteer override. |

Participants can record a dispute; the Librarian can reject a claim and require new, separately corroborated evidence before certification. Preserve earlier claims and decisions; corrections append references/reasons rather than rewrite them. If a Librarian is also a participant through an inconsistent/changed role assignment, fail role/party validation rather than permit self-certification. This is a manual evidence process with human review, not a claim that collusion is technically impossible. A future provider integration needs separate authentication, signature, replay and identity-mapping review.

Opening or releasing a meeting link produces, at most, LINK_RELEASED. It creates **no** claim, corroboration, verification, participant count, completion certificate or credit entitlement. Reports must distinguish eligible registrations, link releases, pending claims and manually verified participants; joining attempts must never be labelled attendance.

## 6. Completion, billing eligibility and funding

The package manifest is a deterministic, server-generated SHA-256 digest of agreement context/price/policy plus the ordered session IDs/revisions and verified evidence IDs/intervals. SQL recomputes it from locked data using a reviewed canonical encoding, not user-provided titles or JSON property order. It is an integrity/stale-consent check, not a cryptographic attendance detector.

An assigned Librarian can certify the request only when:

- At least one non-cancelled session is explicitly Completed, both expected participants have verified evidence for every completed session, and no Scheduled/Live/Awaiting-review session remains.
- The owning Volunteer attests the whole agreed service was delivered and the exact requester accepts that same claim/manifest. No active dispute/withdrawal invalidates it.
- Roles, active same-library memberships, request/service approval, exact party bindings and the accepted positive price still validate.
- A transaction locks the aggregate, recomputes the unchanged manifest and inserts the unique immutable certificate, sealing further session/evidence edits. Concurrent new scheduling or stale acceptance fails.

Cancelled/no-show/merely scheduled/link-released sessions provide no attendance/payment entitlement. Several completed sessions collectively fulfill the one package; their count does not multiply the charge. No per-minute price, rounding, credit grant or retroactive completion is derived from the existing schema. A post-certification dispute blocks an unpaid posting; if already paid, it opens refund review without changing balances automatically.

### 6.1 Provisional package pricing and partial fulfillment

**Once per approved request is a provisional business policy**, not a schema fact or final authorization to charge. A package can consist of one or several sessions addressing its accepted terms; there is no inferred required session count or duration in the verified schema. Whole-package delivery is established by the Volunteer's delivery claim, the exact requester's acceptance of that evidence manifest and the assigned Librarian's certificate, not merely by finding one Completed row. The full price is frozen once in the agreement; another session does not multiply it.

| Package situation | Session/educational result | Certification and financial eligibility under the provisional policy |
| --- | --- | --- |
| Several verified Completed sessions, agreed work delivered | Preserve each session's evidence and report actual outcomes | One whole-package claim/acceptance/certificate, then at most one settlement if all later financial gates pass. No per-session posting. |
| Work incomplete, no-show or missing attendance | Keep truthful Scheduled/Live/Awaiting-review/cancelled state and evidence; before sealing, parties may arrange a further session within the same accepted terms | No package certificate or charge while obligations remain unmet. A clock ending or one completed session does not cure incomplete work. No partial-price calculation. |
| A session cancelled, with replacement or otherwise fulfilled package | Cancellation remains with reason and never counts as attended; replacements are new session records linked to the same request | Cancellation does not automatically cancel the entire package. Certification requires actual completed replacement/other evidence, whole-package delivery/acceptance, no unresolved session/dispute and no remaining agreed obligations. Include cancelled records/reasons in the sealed manifest. |
| All sessions cancelled or requester declines whole-package delivery | Preserve cancellation/decline evidence; no fabricated Completed row | No certificate, entitlement, penalty, refund or credit transfer merely for cancellation. Alternative cancellation fees/partial settlement need a separate policy/schema review. |
| Disputed before certification or after certification but unpaid | Append dispute, retain evidence, hold further certification/posting; incomplete work cannot be silently accepted | No automatic override, partial charge or automatic dispute expiry. Any proposed resolution must satisfy reviewed evidence/consent rules; unresolved cases remain blocked. |
| Disputed after payment | Preserve original receipt and evidence; route to human refund review | No silent balance change. Only a separately authorized full compensating reversal under 7.3; no second settlement of that request. |

Before package certification is enabled, review how accepted terms describe completion and how unresolved cancellation/dispute cases are handled. If the final pricing model differs, revise this design, agreement consent and constraints before implementation/activation; do not reinterpret a pre-existing agreement or rewrite old sessions/transactions.

Phase 6's duplicate-request SQL must be deliberately extended in a later implementation: old Pending/Approved requests keep their protective behavior; a fully managed request with a valid posted settlement is terminal for booking and may permit a **new** request for the same service. Reversal never makes the original request payable again. Unpaid/disputed completion still blocks a duplicate. Legacy Approved requests are not silently closed or declared paid; legacy adoption/rebooking remains a review gate.

### 6.2 Unresolved starter-credit/funding policy — posting blocker

**No starter-credit/funding policy has been approved. Live settlement must remain disabled while it is undecided, even for wallets that currently have sufficient recorded balances.** A schema, session-completion, account-enrollment or design approval does not resolve this gate. Nonfinancial sessions/verified educational reports may proceed under their own approvals; certificates and existing balances are never represented as already paid.

The policy review must decide whether only acknowledged existing balances may circulate or whether a future funding source is needed; how new zero-balance members obtain spendable credits; who authorizes funding, eligibility/limits and its library-specific source/counter-account; how funding provenance, reversals, conservation/reconciliation and audit are represented; and what participants are told when an educational package cannot be paid. An explicit approved decision to use existing balances only, with no grants, is a possible policy decision, **not the current default authorization**. If minting/grants/top-ups are chosen, the present two-party transfer ledger is insufficient for that source workflow: submit a separate balanced funding design and approval before adding it.

Do not invent a starting amount, insert grants or reserve/transfer credits to make a demonstration work. Preserve known-zero Admin registrations at zero, and hold unknown/null/negative balances for review. Opening enrollment only acknowledges an existing amount; it creates no funds. Admin/Librarian receive no arbitrary balance-edit field, and library balances cannot be combined to overcome a shortfall. For example, funds in Mdantsane cannot pay an East London package.

No reservations are introduced. **After** funding policy and live posting are explicitly approved, check exact-wallet funds at settlement; if unavailable, keep the completion certificate and show an unpaid/blocked reason, with no journal/balance writes. Funding-policy decision evidence must be a separately reviewed deployment prerequisite, not a browser flag or an operator's assertion at posting time.

## 7. Opening balances and atomic settlement

### 7.1 Separate account enrollment gate

Schema installation creates empty account/journal tables. **Do not auto-enroll or backfill all wallets.** After separate approval, an assigned Admin reviews a cohort's exact membership IDs and current non-null/nonnegative balances on the Windows system/restored copy. Under locks, create one account per approved wallet with that actual balance, actor, timestamp and reason. Do not change the existing balance or claim its legacy origins are verified. Null/negative/ambiguous/different-library records stop enrollment. Reject mismatched reviewed values rather than silently refreshing approval.

For newly created memberships, preserve existing Admin registration's zero balance. A later reviewed version can enroll that known-zero account in the same transaction; this is not a starter grant. Membership bindings/opening fields are immutable. No historical Transactions is converted into an entry.

For an enrolled account:

`current membership balance = acknowledged opening balance + SUM(post-cutover signed ledger amounts)`

Use SQL bigint arithmetic for reconciliation/range checks; current balance/individual amounts remain exact ints. Opening balances represent a declared legacy starting point, not a fabricated balanced history. The new transfer journal conserves aggregate credits from that starting point; it cannot certify all pre-cutover activity.

### 7.2 Posting algorithm (design pseudocode, not executable SQL)

```text
Check reviewed schema version, approved pricing/funding policy, separate live-posting approval,
enabled posting gate and authenticated Librarian session. Fail closed if any is absent.
Begin caller-owned SERIALIZABLE transaction with XACT_ABORT semantics.
Acquire the existing transaction-owned TIMETOCREDITAPP:admin-writes lock first.
Revalidate locked current person/credential proof, Operator assignment and library.
Lock request/agreement/completion; verify new provenance and no legacy transaction.
Check latest evidence/dispute state, accepted manifest, current approval and parties.
Authorize scope before looking up or returning any idempotency receipt.
Same key + same operation/context: return original receipt, no new effects.
Same key + different context: conflict. Existing settlement for request: no second charge.
Lock both Credit_accounts in ascending account_id order, then their membership caches.
Require same frozen library, exact agreed llid/vlid, active memberships, unfrozen accounts.
Reconcile both caches to opening + ledger; freeze/hold discrepancies through audited review.
Require requester balance >= A and Volunteer balance + A <= SQL int maximum.
Insert one immutable managed Transactions SETTLEMENT header with real type/status IDs.
Insert BOTH ledger entries in one statement: requester -A/D; Volunteer +A/C.
Assert exactly two distinct accounts, correct parties/library, opposite A and zero sum.
Compare-and-set BOTH cached balances; require one affected row per account.
Commit all header/entries/cache changes together and return the durable receipt.
```

`operator_id` and `posted_by_person_id` must identify the same current assigned Librarian. Header amount is the agreed magnitude; financial direction comes from the entries/operation kind. Header price/context must match the certificate/agreement. A legacy Transaction referencing this request, an unbound account or any mismatch blocks posting; never assume a legacy payment was unpaid.

Use the same initial application lock/order as existing writes so account removal, new request creation, password changes and posting cannot race through different lock domains. The financial wrapper should compare the existing credential fingerprint against the locked Persons record using existing Node helpers; no hash/HMAC/secret goes to the browser or ledger. Retain session cookies, role mapping, bcrypt and CSRF unchanged. Native bindings need explicit datetimeoffset/datetime2, uniqueidentifier, rowversion/binary and integer types; the current all-number-Int/otherwise-NVarChar helper is insufficient for the proposed new types.

Simple example: enrolled requester balance 8, Volunteer balance 0, agreed amount 2. A successful settlement produces balances 6 and 2, one header, deltas -2/+2, and `SUM(delta)=0`. A second session or repeated click cannot produce another settlement for the request. A failed second balance update rolls back the first update, both entries and the header.

Unique/check/FK constraints prevent malformed rows/replays, while exactly-two/zero-sum and context invariants are asserted before commit inside controlled procedures. Direct insert/update/delete on managed journal/evidence is denied. No pending header is committed with one/missing leg; consumers use committed managed headers/entries and never infer ledger truth solely from a mutable generic status name. Only authorized modules may write balance columns; out-of-band drift causes a hold, not an automatic repair. If reconciliation fails, abort the posting with no financial effects. Any durable freeze/event must be written through a separately authorized transaction after the failed posting's rollback is confirmed; a freeze written inside an aborted transaction would also roll back. A failed freeze/log attempt must raise an operational alert, and every subsequent posting still fails the mandatory reconciliation check. Never claim an aborted transaction persisted a freeze.

Retries need a global unique idempotency key plus the permanent unique settlement/request key. Return a scoped receipt only after fresh authorization; never reveal another library's receipt through a guessed key. A deadlock/confirmed rollback can use a bounded same-key retry with all checks repeated. **Lost commit acknowledgment is an unknown outcome**, not proof that nothing saved: query the durable scoped key/request receipt before retrying. Do not reuse the current generic “Nothing was saved” message for an unconfirmed financial commit outcome.

### 7.3 Reversal and audit rules

A full reversal requires an unexpired, scoped Admin authorization for that original managed settlement and a current assigned Librarian executor. Recheck the authorizer, original two immutable entries, amount/accounts and library. Reserve one reversal source permanently using a unique index; consume the authorization once. Refuse legacy/unclassified transactions, a reversal source that is itself a reversal, partial amounts or changed recipients.

In one transaction, create a REVERSAL header linked to the original/authorization and inverse entries: original Volunteer `-A/D`, original requester `+A/C`, with both caches updated and all conservation/range checks repeated. The original header/entries remain unchanged; its receipt derives a linked reversal state. A reversal never enables a second settlement of the original request.

A revoked membership may receive its exact historical refund through this controlled path without regaining UI/login membership rights; normal settlement still requires active memberships. Hard-frozen/unreconciled accounts or insufficient Volunteer funds block the entire reversal for review. No partial refund, overdraft, new account substitution, deletion or ad hoc cache correction. User-visible original and reversal receipts remain distinct.

## 8. Permissions, scoping and consistent UI

| Role | Proposed Phase 7 actions after approval/activation | Boundaries |
| --- | --- | --- |
| Admin | Assigned-library session/ledger oversight; reviewed account enrollment and freeze/unfreeze; membership deactivation; full reversal authorization | No arbitrary balance edit, direct settlement post, request decision or cross-library authority. |
| Librarian (`Operators` internally) | Assigned-library attendance review, request completion certification, eligible settlement queue/posting and authorized reversal execution; reports | Cannot approve/reject Volunteers' requests or claim somebody attended by merely viewing/joining a link. |
| Volunteer | Own approved request terms, accepted-agreement scheduling, own session lifecycle, own attendance/fulfillment attestations and earning-account history | Exact registered membership only; no self-certification, learner impersonation, credit posting or account editing. |
| Library User | Exact owned request terms, eligible link access, own attendance/acceptance/dispute, verified joined history and own account statements | No guest enumeration, another requester's meeting link, attendance certification, request self-approval or balance edits. |

All lists, details, counts, exports, mutations and idempotency receipts enforce SQL scope. For managed history use the **frozen agreement/header library**, not a reassigned current service path. Mutating eligibility also requires current role and exact active memberships; drift between frozen/current context blocks action instead of moving history. Personal history requires ownership of the exact currently active bound account, not just another registration at the same library. Revocation never reveals other-library retained data. Historical-access exceptions require separate review.

Preserve current endpoints/role mapping and shared components. Reuse `backend/pages/admin.html`, `frontend/admin.js`, `member-workspace.js`, role page definitions, `admin.css`/library theme/icons, real search/filter/pagination, existing forms/dialogs and notifications. Keep all confirmed menus and header Logout. Proposed actions fit existing pages:

- Admin Online Sessions/Reports/Time Credits gain scoped managed views alongside clearly labelled legacy context.
- Librarian Session Reports provides review/completion/settlement actions for genuinely eligible rows and confirmation dialogs, without a separate-looking financial app.
- Volunteer Schedule Session/Manage My Sessions become live only after their gate is ready; use My Credits/Transaction History for exact earnings.
- Library User My Service Requests exposes terms/acceptance; Available Sessions handles eligible links; My Joined Sessions separates verified attendance from attempts; credit pages show exact posted entries.

Return no meeting links in ordinary lists, counts or CSV exports. Show truthful unavailable states until the corresponding gate/relationships are ready, never fake buttons or zero participation. Old Transactions remain explicitly labelled legacy context in Admin oversight; personal statements include only exact managed entries and their acknowledged opening balance. Update Admin aggregate/CSV logic to avoid treating legacy header amounts or both journal legs as new net earnings. Preserve the existing legacy views during rollout rather than silently recategorizing their rows.

### 8.1 Membership-revocation compatibility review across existing endpoints

Code review against the unchanged Phase 6 baseline confirms that `loadIdentity` reloads memberships on every request, but **none of the existing membership queries tests the proposed revoked_at_utc column**, because it does not yet exist. The middleware comment about revoked access currently refers to removed/changed assignments, not soft revocation. Adding columns alone is unsafe; changing only the new session API or only loadIdentity is also insufficient. The following is a required implementation checklist, not a claim these fixes exist in this documentation PR.

Active membership means an exact, valid role/member/library row with all three revocation fields NULL. A partial revocation tuple is a schema/data inconsistency and fails closed, not an active row. Apply SQL predicates to the membership aliases used by each query, plus locked service/procedure validation for mutations; centralize reviewed query helpers without trusting session/browser library IDs. Count ambiguity among **active** local rows, while retaining revoked rows for history/reference protection.

| Existing code / query surfaces reviewed | Required compatibility behavior before revocation is enabled |
| --- | --- |
| `backend/database/identity.js` loadIdentity; `backend/middleware/access.js`; `backend/auth/authorization.js` | Filter both Volunteer and Library User membership UNION branches to active rows on every authenticated request. No active library denies access/destroys the authenticated session; one revoked library disappears while other valid libraries remain. Keep Admin assignment from Itadmins and Librarian assignment from Operators; their assignments do not acquire a fabricated membership-table dependency. Never fall back to an unfiltered query after a SQL/metadata error. |
| `backend/volunteer/repository.js` MEMBERSHIP_SCOPE, OWNER_PREDICATE/SERVICES, REQUESTS, CREDITS and dashboards; `backend/volunteer/service.js` assertVolunteer/offerService/decideRequest | Require the owner's exact active vlid for all own service/request/credit reads and actions. Request decision eligibility also needs exactly one active requesting llid in that library. Update both EXISTS and COUNT predicates and can_decide, not just the outer list. No retained revoked vlid becomes usable through another active registration. |
| `backend/library-user/repository.js` MEMBERSHIP_SCOPE, SERVICE_MEMBERSHIP, SERVICES, REQUESTS, CREDITS and dashboards; `backend/library-user/service.js` assertLibraryUser/requestService | Require an active requesting membership in the service's library and an active owning Volunteer membership. Credit reads use exact active llid; repeat these checks under locks at request creation. Do not select a revoked first row, count it as an active duplicate, or combine another library's wallet. Legacy requests have no frozen llid: existing nonfinancial reads remain scoped to current active library membership, never become financial/session ownership proof or permission to adopt an old account. |
| `backend/operator/repository.js` MEMBERS/VOLUNTEERS/SERVICE_SCOPE, shared Admin SERVICES, REQUESTS, counts/reports; `backend/operator/service.js` decideService | Active member/Volunteer directories and totals exclude revoked memberships. Service approval eligibility requires the service's exact active vlid. Request-history/report queries may retain scoped historical rows, but must not label revoked people active or expose an approval/join/action based on them. Preserve read-only Library Members behavior and correct local membership number/balance. |
| `backend/admin/repository.js` PEOPLE/library_count, dashboard counts, BALANCES and reports; `backend/admin/service.js` member/registerExisting/updateUser/removeUser | Default active directories/counts use active rows. Explicit assigned-library historical/retained-wallet oversight can include revoked rows with a visible revoked state, never as eligible registrations. Separate active-target editing from history selection by exact membership ID; do not let a person-ID lookup choose between old and new rows arbitrarily. Re-registration blocks active duplicates, reserves all old membership numbers and creates a new known-zero row; it cannot clear revocation or transfer balances. Protect shared Persons edits across retained as well as active library history. Historical reference/delete checks must still include revoked rows. |
| `backend/admin/write-store.js` decideService, offerService, decideRequest, createServiceRequest | Repeat active owner/requester predicates in final INSERT/UPDATE SQL, including nested local-registration counts. Generic selects used by assertVolunteer/assertLibraryUser and Admin target logic must be interpreted explicitly as active or historical, never globally hide retained rows. Hold the existing shared transaction lock through validation/write. |
| `backend/auth/profile-service.js` and all role-specific run guards | Volunteer/Library User profile and password actions still require at least one current active membership when the write transaction revalidates the role. An old session or active registration in another library cannot authorize a library-specific revoked target. Admin/Librarian keep fresh assigned-library guards and credential rotation. |
| `backend/admin/session-scope.js`, all current session-unavailable paths and future agreements/participants/receipts/exports | Gate Admin discovery before DDL; explicit active exact-membership eligibility for new session mutations/links and personal history. Historical Admin/Librarian reports use their current assignment plus frozen library/context; retained evidence is visible only under an explicit scoped history permission and cannot restore participant access. Financial refund-to-original-wallet is the narrow 7.3 exception, never an authentication exception. |

Rollout invariant: no running worker, export/report endpoint, profile path or final SQL action may use the old unfiltered authorization semantics once revocation fields are available. Detect only complete approved schema stages; baseline queries may omit the columns solely on the verified baseline schema where revocation cannot exist. On a recognized stage containing them, enforcement is unconditional even with session/account/posting flags off. Unknown/partial metadata or unavailable permissions deny access; no retry against the baseline query. Drain old processes before migration, deploy matching guards/tests, and do not offer deactivation until the full checklist passes.

Assigned Admin/Librarian visibility of retained history does not authorize a revoked user to act. For example, revoke a Volunteer's East London vlid while their Mdantsane vlid remains active: they may sign in for Mdantsane, but cannot access the East London service detail, link, request decision or account statement by changing an ID. A new East London registration must not restore the old bound agreement/session/wallet. Scoped Admin/Librarian historical reports still retain the original attribution. Admin safe-removal reference checks and allocation uniqueness must examine all retained records, including revoked ones, so hiding them from active lists cannot erase history or recycle identifiers.

## 9. Independently reviewable implementation milestones and approvals

The following five milestones are separate implementation/review units, preferably separate Draft PRs after this design is approved. Review each against its own schema manifest, authorization inventory, copy-test evidence, rollback boundary and UI regressions. Acceptance of one milestone does not authorize the next or implicitly enable production features. Core educational sessions can be piloted without accounts/ledger tables; attendance/session completion can be accepted before package certification and all financial work.

| Milestone | Deliverable and dependencies | Exit evidence / explicit limits |
| --- | --- | --- |
| **1 — Schema compatibility and safe migration design** | Fresh read-only metadata/data-quality/permissions review; backup/restore rehearsal; versioned per-stage manifests and reviewed additive up/down scripts; default-off application gates; typed SQL adapter plan; all-role revocation compatibility and Admin auto-discovery fix. No production DDL is part of implementing this milestone. | Exact baseline/session/package/accounts/settlement stage recognition, rejection of partial/unknown shapes, unconditional revocation enforcement when columns exist, all existing role regressions, and restored-copy up/failure/down evidence for the proposed next stage. Review scripts before separately authorizing their execution. |
| **2 — Online sessions and access control** | Depends on accepted milestone 1 and separately authorized session-core migration/reference initialization. Session core in 4.0: provenance, exact agreement/consent, typed schedule, expected participants, lifecycle/link events, request/service/party/library SQL scope, safe link release, role pages/reports in shared UI. | New approved-request-only ownership and exact active members proven; revoked/cross-library/forged-ID access denied, links private, revision/CSRF controls, truthful Scheduled/Live/Awaiting-review states and desktop/mobile navigation. No Completed/attended claims before milestone 3; no account/credit effect. Production pilot enablement is its own recorded acceptance decision. |
| **3 — Attendance verification and session completion** | Depends on accepted milestone 2. Authenticated own interval claims, distinct-party corroboration, assigned-Librarian review/verification, disputes, explicit session completion and truthful educational reports using Session_events. **Separately reviewable extension:** two package-proof tables/procedures, matching whole-package attestations, immutable manifest/certificate/seal after provisional pricing/completion terms are approved. | Manual evidence is labelled accurately; link release never means attendance; test missing/inconsistent/cross-session evidence, cancellation, incomplete multi-session package, disputes, stale consent and concurrent sealing. Session MVP can exit without the package-proof extension; then package certification/payment eligibility remains unavailable. Neither session nor package completion posts credits. |
| **4 — Wallet/account enrollment and reconciliation** | Independent of package proof; requires accepted milestone 1, exact active membership controls and separately authorized account schema. Add the two account-control tables/procedures and reviewed balance permissions; establish exact-wallet statements and reconciliation/freeze audit. Enrollment itself is separately authorized against an exact cohort/opening manifest. | No automatic enrollment/backfill/funding. Current balances unchanged; acknowledged openings match exact reviewed membership amounts, null/negative/changed amounts stop, library balances stay separate, drift blocks writes and freeze history is durable. Tests preserve managed session functionality even with accounts absent or unenrolled. Settlement stays disabled while funding policy is unresolved. |
| **5 — Credit settlement and reversals** | Depends on accepted milestones 2–4 including package proof, **explicit approved pricing/credit-unit and starter-credit/funding policies**, separate settlement-schema/reference approvals, least-privilege Windows principal, immutable headers/paired entries, idempotent posting and two-person full reversals. | Native SQL atomicity/failure, exact two-leg conservation, no overdraft, duplicate/concurrent/lost-commit protection, authorization, reconciliation and reversal tests pass on restored copy; inspect scoped pilot receipts and recovery evidence. Separate live-posting approval required. No grants/funding workflow is added by this milestone unless separately designed and approved. |

### 9.1 Separate authorization checkpoints

| Checkpoint | Concrete material to review | What approval permits / does not permit |
| --- | --- | --- |
| **A — Design / milestone implementation** | This proposal, unresolved policies, selected milestone scope and acceptance plan | Allows only the expressly approved implementation work. No production schema/record mutation, enrollment or posting. |
| **B — Migration execution, per schema stage** | Fresh actual schema, exact reviewed scripts/object checksums and grants, backup/restored-copy results, maintenance/rollback plan and compatible release | Only that additive stage's DDL on the named approved target. No reference inserts, existing-row ownership tagging, opening enrollment or credit posting. Later stage needs its own approval. |
| **C — Reference initialization** | Exact actual Statuses/Transaction_types values, unique intended names/semantics, insert-only delta and verification/rollback evidence | Only approved missing reference inserts. Session names can be approved separately from financial names; never rename/delete/reinterpret existing rows. DDL approval does not authorize this step. |
| **D — Session feature activation** | Accepted milestone-2/3 role/API/browser tests, correct schema/reference stage, library pilot scope and operational disablement plan | Only approved educational features, with truthful unavailable states for unfinished milestones. No enrollment, funding, inferred historical ownership or posting. |
| **E — Opening balance enrollment** | Exact library/llid/vlid/cohort, current reviewed amounts, actor/reason, locks and reconciliation evidence | Only acknowledgment of those current balances, preserving their values. No auto-refresh of changed approvals, zeroing unknowns, grants or transfers. Account-schema approval is not enrollment approval. |
| **F — Funding and pricing policy** | Explicit starter-credit/source decision (including a possible existing-balances-only decision), new-zero-member handling, credit unit/package terms, conservation/audit implications and participant notices | Resolves business prerequisites; it alone executes no grants or transfers and enables no posting. If a funding mechanism needs more structures, return for separate design/migration/implementation approval. |
| **G — Live credit posting** | All financial prerequisites, approved policies, exact library pilot, native failure/concurrency/recovery results, current dependency-remediation review, least-privilege permissions and monitoring/kill switch | Only reviewed settlement/reversal workflow activation. Never authorizes a new funding source, historical backfill or destructive schema rollback. |

Legacy adoption, if ever proposed, also requires a separate concrete review; no milestone authorizes inferring old session ownership, transaction beneficiaries or payment state. Reviewers may approve nonfinancial milestones while withholding financial policies. The acceptance record must name the specific milestone/checkpoint rather than treating “Phase 7 approved” as blanket database permission.

Preflight uses a **disposable restored copy on a separate instance**, named TIMETOCREDITDB to satisfy the existing database-name guard. Verify the actual backup can be restored, schema/version support, disk/log capacity, restore point/log chain and rollback duration. The cloud cannot inspect live data/permissions or certify native T-SQL behavior on the laptop.

Read-only preflight must check the actual SQL Server/Express and ODBC versions, Johannesburg zone mapping, trusted constraints/indexes, metadata/EXECUTE permissions, unique intended reference names, duplicate active memberships and null/negative/overflow-prone balances. Keep personal records and credentials local; review aggregate anomalies and a sealed local cohort manifest, not an exported record dump or a guessed ownership report. A fresh schema export and restored-copy findings must match the specific proposed stage before its scripts are approved.

The later reviewed migration must use a bounded maintenance window, `XACT_ABORT`/TRY-CATCH and transactional SQL Server DDL where supported. Order within the approved stage: required existing nullable additions/candidate indexes; agreements and session FKs/participants/events for session-core; completion evidence/certificates only for the separately selected package-proof extension; accounts/account events for account readiness; Transactions context and ledger, then reversal authorization/header FK for settlement. Complete each stage’s constraints/indexes/procedures/grants and postflight before activating that stage; do not install all nine tables as a prerequisite to the session MVP. Self/circular reversal FKs can be added after both tables/columns exist; no cascading cycles. All FKs are validated and trusted. Do not use destructive rebuilds or IF-EXISTS logic that hides a partially wrong schema.

The existing in-memory session store/rate limits remain local-development limits. Keep an initial pilot restricted to a controlled single-instance environment; public/multi-instance deployment additionally needs HTTPS, a reviewed persistent/shared session store and coordinated rate limiting, without automatic SQL session-table creation or changes to role/login semantics.

Current metadata export omits SQL definitions. A future guard/export extension must compare approved check/index/filter/procedure signatures or definition **hashes** without exporting SQL bodies, credentials or user records. At each migration boundary accept only the reviewed preceding and succeeding complete stage manifests; reject partial/unknown objects, out-of-order dependencies and incomplete VIEW DEFINITION. Do not simply ignore new PKs/FKs/checks or disable the guard. Current `admin-schema.json` remains untouched in this design PR.

Record script/contract checksums, expected object manifest, Windows executor identity, backup/restore reference and UTC apply/rollback events in restricted versioned deployment records. No new migration-journal table is required by this proposal. After uncertain deployment acknowledgment, compare actual metadata with the manifest before retrying; do not assume a batch did or did not commit. New request provenance, reference initialization, opening balances and managed feature activation each have separate verified checkpoints.

## 10. Explicit rollback plan

| Checkpoint | Safe response | Preconditions / prohibited actions |
| --- | --- | --- |
| Before schema change | Stop the deployment; retain current application/data | No migration ran; no repair/backfill needed. |
| Failure inside expansion transaction | Roll back DDL atomically; compare metadata/old-column invariants to the preflight manifest before resuming writes | Test failure injection at each step on the restored copy. Never proceed with untrusted FKs or partial objects. |
| Expansion committed, **no data used in the objects being removed** | Pause/drain all writes; run a separately reviewed stage-specific down migration in reverse dependency order; remove only that stage's added objects/columns and recorded new reference rows that are demonstrably unused | All new tables in the down manifest empty, every removed added business column still NULL, no revocation/managed request/session/header/consent/opening record using those objects, no dependent later stage or external reference. Full rollback requires all nine tables empty if installed and every added business column NULL. An empty unused later stage may be removed while retaining earlier stages only if their complete manifests, data and permissions remain intact. Preserve all original columns/rows, including legitimate core writes after expansion. Refuse down migration on any unmet condition. |
| Any managed request/session/event/account/consent **or membership revocation exists**, even with no posted credits | Disable Phase 7 actions/posting, retain schema/evidence and run a compatible read-only/maintenance release; investigate/forward-fix | Do not drop context/attendance or clear revocations. Phase 6 would ignore revocation and cannot be a safe downgrade. Missing settlement alone does not make destructive rollback safe. |
| Any settlement/reversal committed | Disable new posting; retain immutable journal and compatible authorization; reconcile; use separately authorized business reversals where appropriate | Never delete ledger rows, reset cached balances, reuse a settlement key, replay with a new key or drop schema to undo money-like effects. Compensation preserves the original audit trail. |
| Disaster/corruption | Operator-led backup + log/tail recovery to a verified consistent point, rehearsed on a copy; reconcile ledger/cache and scoped durable receipts before reopening | Any production restore/data-loss window requires separate explicit approval. Preserve incident/audit evidence; never blindly restore an old backup over later legitimate activity or infer which payments need replay. |

Feature kill switches must not disable ownership/revocation checks or hide posted receipts needed for reconciliation. A data-bearing rollback is operational disablement with retained history, not an automatic destructive down script. Refunds are business transactions and do not substitute for backup recovery.

## 11. Required tests and acceptance evidence

The following are **planned implementation/migration tests**, not claims that an unimplemented migration has passed. Only the existing baseline suite can run in this documentation PR. All future database-changing tests use isolated fixtures or a disposable restored SQL Server copy, never the real database.

Checks actually executed for the original documentation-only design PR #7: `npm run check` passed; `npm test` passed **224 tests**; `git diff --check` passed. At that point only this Markdown file changed, so runtime code, schema contract, lockfile, authentication and UI remained the merged baseline. Milestone 1 results are recorded separately in PHASE7_MILESTONE1.md. The existing Chromium suites were inspected and are required at implementation gates; they were not rerun for a documentation-only change. No migration or settlement test was executed because those implementations are not yet authorized or present.

| Area | Required cases / expected evidence |
| --- | --- |
| Additive migration | Up from exact reviewed schema; rerun/version handling; abort partial/wrong schema; old-column row checksums/row counts preserved; legacy new fields NULL; no inferred links/openings; trusted FKs/indexes/checks match manifest. Inject failure at every DDL boundary and verify full rollback. |
| Independent milestones / approvals | Session-core alone works with no package-proof/account/ledger objects and zero balance writes; session-only completion cannot certify a package or enable posting. Reject out-of-order/unreviewed stage variants. Schema, reference initialization, session activation, opening enrollment, policy resolution and live posting each require their own recorded approval. An enrolled sufficient-balance wallet still cannot settle with funding policy undecided or live posting disabled. No implicit grants, starter amount or cross-library pooling. |
| Conditional constraints | Reject NULL/UNKNOWN bypasses, managed row without context, illegal phase version, malformed times, XOR account/participant errors, duplicate references and cross-library composite-FK violations; legacy values remain valid without coercion. |
| Guard/deployment | Old/new complete epochs accepted only by compatibility build; unknown shape/disabled/untrusted FK/missing metadata rejected; active constraints checked; flags-off Admin sees no auto-enabled sessions despite FK path; no old worker survives cutover. |
| Authentication/lifecycle | All four roles retain login/bcrypt/CSRF/logout/password rotation. Execute the entire 8.1 endpoint/query inventory with revocation before login, during a session and between service validation/final SQL write; test last membership versus one of several, all new-feature flags off, partial tuples and schema/metadata failure. Revoked actors lose their scoped old/new lists/details/actions/exports immediately while other active libraries work; Admin/Librarian explicitly permitted history remains scoped, labelled and non-authorizing. Re-registration must not retarget old accounts, recover old links or inherit balances. Active counts/EXISTS/COUNT/can_decide agree; reference protection/number allocation retain revoked rows. Rollback must refuse to erase revocation or deploy an old reader ignoring it. |
| Scheduling | Approved owned request/service, new provenance and accepted terms; wrong-owner/library, duplicate/ambiguous membership/status, stale revision, swapped parties and legacy-without-adoption denied. Validate actual dates, Johannesburg time/10:00–18:00 start/end ordering, lengths and safe URL schemes; no automatic Live/Completed transition. |
| Participation privacy | Another requester/Volunteer/library, manipulated session/participation/event IDs, body actor/role flags, stale/revoked eligibility and out-of-window link access denied. Lists/CSV never reveal URLs. Repeated LINK_RELEASED or forged browser/webhook payload gives no attendance/payment. |
| Evidence/completion | Own claim, distinct-party corroboration, assigned Librarian verification, consistent intervals; reject self-corroboration, cross-session references, future/reversed intervals, missing party, disputes, stale manifest and concurrent scheduling. Verify the 6.1 multi-session/incomplete/cancelled/replacement/disputed package cases; two or more sessions produce at most one whole-package settlement, all-cancelled never certifies and a cancelled row is never counted as attended. Require fresh package acceptance; sealed set immutable; no-show/cancellation/clock passage cannot certify. |
| Enrollment/reconciliation | Exact reviewed llid/vlid/library/opening amount; reject null/negative/changed/duplicate/other-library wallets. No historic Transaction inference, no default-zero unknowns. New known-zero registration stays zero. Cache/ledger drift blocks posting without repair; any separately committed freeze survives, while an aborted transaction cannot pretend to persist one. Freeze/unfreeze audit preserved. |
| Atomic settlement | Requester -A, Volunteer +A, two exact distinct accounts, zero sum and matching header/price/completion. Existing cache equals opening+ledger. Reject overdraft, NULL/frozen/revoked accounts, recipient overflow, legacy transaction ambiguity, incomplete/disputed request and swapped membership. Inject failures after header, each entry and each cache update; all changes roll back. |
| Concurrency/retry | Two workers/different keys for same request produce one settlement; same key same context returns one scoped receipt; same key different context conflicts; no cross-library receipt oracle. Concurrent spending/role change/revocation/profile-password change/deadlock obey lock order and fresh proofs. Simulate lost commit acknowledgment and prove receipt-based recovery with no double debit. |
| Reversal | Valid Admin authorization + current Librarian; exact inverse pair, original unchanged. Expired/wrong-library/wrong-source/consumed approval, partial refund, insufficient funds, reversal-of-reversal and concurrent duplicate refunds fail atomically. Original request can never be settled twice. Revoked refund does not restore membership access. |
| Rollback/recovery | For each independently installed stage, empty down retains original business rows; down refuses any managed/request/revocation/opening/evidence/ledger data or referenced new lookup, and any later stage depending on its objects. Compatible disabled release retains authorization/history; restore rehearsal and post-recovery reconciliation/receipt handling documented. |
| Reports/UI regressions | True separate counts for link releases, claimed and verified participation; correct frozen-library attribution; personal statement only exact account entries; legacy header/paired-leg totals never double counted. All current CRUD/approval/request/credit-read/profile/report behavior and all nested menus, theme, header Logout, hamburger/auto-close/outside/Escape, hidden scrollbar, loading/validation and desktop/mobile layouts pass existing Chromium suites. |
| Native SQL/permissions | Real msnodesqlv8/ODBC datetimeoffset, binary/revision, GUID, rollback/error and output behavior on the copy; typed parameterization; direct journal/evidence/balance DML denied; only approved EXECUTE paths succeed; concurrent balances use bigint arithmetic without float loss. |

During implementation retain `npm run check`, `npm test` and all existing browser commands (`test:browser`, `:writes`, `:sidebar`, `:librarian`, `:volunteer`, `:library-user`). Add meaningful session/finance API/unit/SQL integration suites only after review; no mock-only result can certify migration correctness. Save copy-test manifests, conservation/reconciliation reports, failure/rollback outcomes and role/browser evidence for the final implementation PR.

## 12. Current dependency audit and limits

The design review reran `npm audit --omit=dev --audit-level=high --json` on the unchanged lockfile. It reports **two inherited high-severity findings**: `@azure/identity` and `@azure/msal-node`, through `mssql@12.7.11 → tedious@20.3.8 → @azure/identity@4.14.0 → @azure/msal-node@6.0.1`.

Advisory: [GHSA-xcx6-jx8p-x3h5](https://github.com/advisories/GHSA-xcx6-jx8p-x3h5), MSAL authorization-code flow may disclose parameters to an attacker-controlled endpoint. The reported affected MSAL range is `>=5.0.0-beta.0 <7.1.0`; patched 7.1.0+ is outside current Azure Identity's MSAL 6 range. Npm marks a fix available, but `npm audit fix --dry-run --ignore-scripts --json` reported **0 added, 0 changed and 0 removed packages**, retaining the two high findings. No compatible automatic update was demonstrated or installed. Phase 5's four findings and Phase 6's two are historical audit outputs, not evidence of a dependency change here.

This application selects `mssql/msnodesqlv8` with Windows Authentication and does not configure Azure OAuth. That describes usage, not an exemption from the advisory. No dependency override/update, lockfile change, OAuth flow or deployment is included. Review a supported upstream update in a separate dependency change with native SQL and all-role regressions before financial production activation.

No live laptop/schema/data inspection, DDL, backfill, account opening or payment occurred. Fresh live metadata/records, Windows/SQL permissions, restored-copy migration tests, policy approval and financial activation approval remain required. Current session/history unavailable states, immutable source schema contract, authentication and existing UI/functionality remain unchanged by this documentation-only PR.

## 13. Review requested

Please review the three-table session MVP separately from the later package-proof/account/settlement extensions, and the five milestones and independent approval checkpoints in section 9. Confirm the new-request-only scope, exact wallet bindings, manual evidence/consent and attendance/scheduling rules, provisional whole-package pricing/credit unit, no-overdraft/no-reservation policy, two-person reversal rules and complete revocation-query rollout. The starter-credit/funding decision remains unresolved and blocks settlement; do not treat design or session approval as its resolution. Approve only the named milestone's implementation plan before its code/migration scripts are developed. Production DDL by stage, reference initialization, session activation, legacy adoption, baseline enrollment and live posting each still require concrete separate reviewed authorization. Keep the inherited two high dependency findings visible for remediation review. Design PR #7 has since merged and Milestone 1 compatibility/preparation has been separately authorized; PR #8 has since merged; the schema-variation investigation is tracked in a separate follow-up Draft PR pending review. No production database execution or later-milestone activation follows from that authorization.
