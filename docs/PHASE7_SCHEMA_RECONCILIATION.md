# Phase 7: read-only investigation of the existing-session schema variation

25 October 2026, Africa/Johannesburg. **Investigation and recommended plan only.** No contract admission, runtime authorization change, migration rewrite/execution, reference initialization, data backfill or feature activation is authorized by this update. The fresh schema-before-m1.json file has not yet been supplied in this conversation; the findings below distinguish repository evidence from the user's reported discoveries. No real SQL Server connection was made.

GitHub inspection on this date shows PR #8 is already merged (`main` merge commit `0341ea9`). This investigation cannot make that merged PR Draft/unmerged again and does not modify main directly. Corrections are kept on phase-7-milestone-1 for a new, unmerged follow-up Draft PR. No merge/revert/rewrite of main is performed.

## What is known, and what remains to verify

Repository evidence is the original 22 October export and contracts: 17 tables, 82 columns, 17 index objects/column rows, 24 FK objects/column rows, zero checks/triggers. baseline-v1 expects has_default=0 on every column. Its Online_sessions has no request_id, and it has no Session_participants table. The historical contract describes that export, not every legitimate subsequent database variation.

The user reports a successful fresh export with can_view_definition=1, 86 columns, 18 indexes, 27 FKs, zero checks/triggers, plus the existing structures below. These are credible reported differences; full column/identity/nullability, composite key/index signatures, constraint names/actions/trust and default behavior await the actual file. Do not manufacture a fresh schema or approved contract from counts. The old uploaded schema-report.json copies in this workspace all describe the same 82-column historical export; they are not the new report.

| Area | Historical expected baseline | User-reported actual variation | Required review of the fresh report |
| --- | --- | --- | --- |
| Tables | 17, no Session_participants | Session_participants already exists | Full table list, exact schema/case/columns/PK, incoming/outgoing dependencies. Actual total table count is not yet verified. |
| Columns | 82; no Online_sessions.request_id | 86; request_id exists, Session_participants includes Session_id and Luid | Types, nullable/identity/computed/default properties and all four net additional columns. Do not guess the participant PK or the remaining column from the count. Retyped/missing columns could be hidden by a net count. |
| Indexes | 17 single-column PK index rows | 18 reported | Distinguish index objects from index-column rows, uniqueness, key order, included columns, filter fingerprints, disabled state and relevant request/session/user coverage. Do not assume which object accounts for the extra row. |
| Session ownership FK | Absent | Trusted FK_OnlineSessions_Request: Online_sessions.request_id → Service_requests.request_id | Exact schema/columns/ordinal, enabled/trusted flags, NO ACTION versus other actions, referenced unique key. Preserve the existing column and FK. |
| Participant FKs | Absent | Session_participants.Session_id → Online_sessions.session_id; Luid → Library_users.luid | Exact names, actions, nullability, trust/enabled state and whether keys are composite. Do not assume these two FKs have the same trust/action properties as the reported request FK. |
| FK counts | 24 single-column relationships | 27 reported | Enumerate every mapping; count objects separately from column pairs. Confirm the three reported links explain the difference without missing/altered old relationships. |
| Defaults | Baseline explicitly expects none | Defaults on Online_sessions.note/status_id, Service_requests.note, Services.note | Presence and names can be compared from current metadata. Values/semantics are not in this export and must not be guessed from the names. Review privately/local-only before any approval; do not remove them to pass validation. |
| Checks/triggers | 0/0 | 0/0 reported | Exact collections and visibility, not just summary counts. Their absence does not establish attendance or membership integrity. |
| Metadata fields | Contract checks a defined subset of each row | Export includes extra column/index metadata fields | Extra properties alone are ignored by the existing matcher. Missing/changed required fields, new objects and has_default changes are real mismatches. Do not strip metadata or coerce types to conceal differences. |

The generic diagnostic conflated “unrecognized shape” with possible incomplete visibility. can_view_definition=1 can coexist with a genuine schema mismatch. It is not evidence that the export failed or that the database should be recreated. Current has_default checks alone would reject these four defaults; the new objects also independently cause rejection.

## Read-only diagnostics now available

The improved offline checker never connects to SQL Server, alters a file/report or registers a schema variant:

```powershell
npm run check:db-stage -- schema-before-m1.json
npm run check:db-stage -- schema-before-m1.json --json
npm run check:db-stage -- schema-before-m1.json --compare baseline-v1 --json
npm run check:db-stage -- schema-before-m1.json --compare session-mvp-v1 --json
```

It reports recognized stage or refusal; expected/actual table/column/index/FK/check/trigger/default counts; missing/unexpected tables/objects; type/nullability/identity/default/index/FK property differences; default column/constraint names; missing required metadata; and check/filter fingerprint mismatch or unsupported syntax. Index/FK object and column-row counts are separate. The optional comparison stage does not add that stage to runtime admission. Exit status remains nonzero for an unknown, partial or nonmatching schema.

Output uses allowlisted structural fields, bounded identifiers and typed numeric/Boolean values. SQL definitions, expression hash values, default values, application rows, arbitrary extra fields, credentials and file-parser snippets are withheld. Unusual identifiers are redacted. Extra metadata fields do not make an unknown schema valid. The strict runtime stages, authentication, feature switches, contracts and migration files remain unchanged in this investigation patch.

Attach the fresh file for an object-by-object comparison. No fresh export is needed merely to use this offline checker if the supplied file already came from Milestone 1. If specific required fields are absent, report them and decide whether a newer read-only export is necessary; never edit JSON to pretend that visibility/signatures exist.

## Can the existing request relationship be reused?

**Recommended: reuse the existing request_id and FK_OnlineSessions_Request if the full metadata confirms their required type, enabled/trusted state, referenced key and safe referential actions.** Do not drop/recreate/rename them to match a preferred generated name, and do not add a second equivalent request FK. An additional future FK to a reviewed agreement would represent a distinct managed-context guarantee, not replacement of this existing relationship. Any supporting index must first be compared with actual existing indexes to avoid duplication.

The structural library path is potentially:

`Online_sessions.request_id → Service_requests.service_id → Services.vlid → Volunteers_libraries.library_id`

The service's owning Volunteer comes from that exact vlid → Volunteers → Persons; the request's learner comes from Service_requests.luid → Library_users → Persons. Admin and Librarian assignment still comes from Itadmins.library_id and Operators.library_id, respectively. Future protected SQL must recheck those paths, current role, service/request approval and exact active memberships; frontend IDs and session titles/notes remain irrelevant.

A trusted FK proves that existing **non-NULL** referencing values satisfy that particular relationship. It does not prove that every session has a request, every request has a valid service/owner/library, the participants match the requester, that current members belonged there historically, or that a session happened. Null links/ambiguous ownership must stay unavailable, not receive a guessed association. No report is enabled merely by discovering this path. Existing linked rows are not automatically adopted into managed Phase 7 provenance, billed or certified as unpaid.

Metadata alone cannot certify data quality. After metadata/plan review, propose a separately approved read-only aggregate review on a restored copy: null ownership links, incomplete request/service/member chains, duplicate active registrations, participant/requester differences, and reference/default ambiguity. Keep personal rows local and report only aggregates. Never infer past ownership from a current membership if the old row has no frozen context.

## Why Luid is insufficient for exact participation/attendance

Session_participants.Luid identifies a person-level Library_users account. One account can have several Libraryusers_libraries registrations, each with its own llid, membership number and credit balance. It does not freeze which exact registration was eligible at participation time, distinguish a removed/rejoined registration, or bind a future statement/payment to that original wallet. Choosing TOP(1), the highest balance or any registration with the same library is unsafe.

Following the session's trusted request/service path can establish its current library scope, then resolve a uniquely eligible current llid for a **new** action. That does not establish historical membership or authorize a backfill. Existing participant rows may represent registration, a link click, manual records or group participants different from the request's luid; the two FKs do not specify that business meaning. Do not delete such rows or impose requester-only rules retrospectively.

The proposed managed model still needs exact requester llid and owning Volunteer vlid, frozen same-library agreement context, stable participation/event references, explicit provenance and current eligibility checks. Luid alone also has no Volunteer subject or attendance evidence. A participant row or released/opened meeting link must never be labelled verified attendance or trigger settlement. Future attendance requires each participant's own interval claim, the other participant's corroboration and assigned-Librarian verification of identities, active memberships, request/service context, consistent intervals and unresolved disputes, with append-only evidence. These safeguards remain necessary regardless of whether an old participant table can be extended.

## Reconciliation choices requiring review, not implementation

1. **Inventory and preservation first.** Record every existing object/default/dependency before choosing a target. Preserve Online_sessions.request_id, FK_OnlineSessions_Request, Session_participants and all their historical rows. No default removal, data cleanup, ownership tagging, schema rename or backfill.
2. **Prefer reuse where the structure proves sufficient.** The existing request link is a strong reuse candidate. For Session_participants, inspect PK/identity, nullability, uniqueness, inbound FKs, current application usage and role representation. An additive extension could be appropriate only if nullable managed provenance/exact llid/vlid and conditional legacy-versus-managed constraints support both learners/hosts without rewriting old Luid values or invalidating old keys. A mandatory Luid or composite (Session_id,Luid) PK may prevent a safe generic Volunteer row. Do not decide this from the table name.
3. **Keep a separate managed participation structure only if justified.** If the legacy shape cannot safely represent exact learner and Volunteer subjects, preserve it as explicitly legacy registration/link history and propose the distinct managed Session_participations/Session_events structures. Document the semantic difference, prevent double counting and do not silently mirror/copy legacy rows. This is a review option, not permission to create duplicate-purpose tables. The actual report must decide between reuse/extension and a separate managed structure.
4. **Retain history without granting current access.** New managed actions require exact active membership; revoked registrations never become usable through another library or re-registration. Any eventual variant admission must also adapt the SQL table/column allowlists, dynamic reference checks, Admin safe-removal protections and role repositories. Legacy participant Luid references are not direct llid FKs: a participant who differs from the requester can require additional conservative membership-removal protection. Never treat such a membership as unreferenced merely because existing request checks find no owned request. Ambiguous history blocks destructive action for review.
5. **Reconcile defaults deliberately.** Preserve all existing defaults. Later managed writers must explicitly supply approved lifecycle statuses and provenance rather than inherit an unknown status_id default. Default names/fingerprints are not semantic proof. If a default conflicts with intended managed behavior, bring a specific compatible writer/constraint proposal for review; do not change existing behavior or reference IDs automatically.
6. **Replace the old source/target proposal only after review.** Current 001-up.sql and its target contract were designed for baseline-v1 without request_id. Its wrong-stage sentinel and caller validation should stop execution against this variation. Current empty-down would remove only objects owned by that old proposal; it must never be repurposed to drop the user's pre-existing request_id/FK/table. Mark the old artifacts inapplicable to this database; do not add broad IF NOT EXISTS clauses that accept partial or arbitrary structures.

No new/revised migration is generated in this investigation. After the report and plan are reviewed, prepare a source-specific additive delta that omits all verified pre-existing objects and preserves existing defaults/data. Its deployment manifest must distinguish preserved source objects from newly introduced ones. The matching down proposal can remove only the latter, only with no managed data/revocation/dependency; pre-existing request_id, FK_OnlineSessions_Request and Session_participants are always retained. Existing nullable/old-session compatibility must be designed per the actual source, not by assuming all request_id values are newly NULL.

## Exact variant contracts, not an unknown-schema exception

Keep baseline-v1 immutable as the historical contract. After evidence/review, propose a separately versioned **exact existing-session source contract** and corresponding **exact managed-session target contract**. Names such as existing-sessions-v1 are provisional and are **not registered/accepted now**. Neither counts, “FK exists,” arbitrary extra tables, wildcard constraint names nor ignoring defaults constitutes admission.

Each approved variant must specify the complete known column/index/FK/check/trigger/default shape, expected visibility and operation permissions. Review how default signatures/semantics can be privately confirmed without exporting literal SQL or secrets; do not accept any default simply because has_default=1. Update exporter/signatures if needed only after that review. Benign extra metadata properties can remain non-authoritative, while every contracted property must match. Unknown/partial shapes keep failing closed, and each migration boundary accepts only its complete reviewed source and target.

Adding a variant identifier to detectStage alone is insufficient: activeSql/activeMembership need an explicit capability mapping for that complete shape; the write store's metadata/read-only table allowlists and reference logic must include actual retained objects; all-role lifecycle/history checks need tests. A source variant lacking revocation columns uses original-schema behavior only when that complete reviewed shape is established. Any target containing revocation fields enforces them unconditionally even with all new feature flags off.

This patch does not make the real database pass validation or certify real login/CRUD compatibility. It keeps the gate closed until metadata review and an approved compatibility update can restore acceptance safely. Future default/reference changes, data adoption, native rehearsal, migration execution, attendance and credit posting remain distinct approvals. All current UI assets, role authentication mapping and financial restrictions remain unchanged in the branch.

## Review sequence and tests

- Receive schema-before-m1.json; run the offline comparison and verify whether all reported differences, required metadata and old relationships reconcile. Share only the structural diagnostic; never attach application records or default/SQL bodies.
- Review the exact variant, reuse/extension decision, default behavior and preservation manifest. No migration rewrite/execution before that plan is approved.
- Then implement the expressly reviewed compatibility/source-specific proposal with tests for missing/changed/extra objects/default signatures, revoked/multiple/rejoined memberships, participant not equal to requester, no duplicate FK/table creation, protected legacy history and down preservation of every pre-existing object.
- On a disposable restored instance only, after approval: native engine/ODBC/permissions tests, old-column row fingerprints/counts, failure injection and rollback, NULL/partial cases, all-role API/CRUD/login/password regressions and browser navigation. Mock metadata cannot certify native SQL correctness.
- Keep sessions/attendance/package certification/enrollment/posting disabled; no automatic activation on a newly recognized trusted FK. Funding/pricing gates remain unresolved. The two inherited high-severity dependency findings remain a separate remediation review, unchanged by this investigation.

Validation for this update covers offline diagnostic privacy/exit behavior and the existing automated suite. No native test or actual-schema approval is claimed. The full actual comparison, participant reuse decision, exact default semantics and revised migration remain pending the fresh report and subsequent review.


### Checks recorded on 25 October 2026

JavaScript syntax and whitespace checks passed. The full automated suite passed **283 tests with zero failures**; **9 opt-in native SQL tests were skipped**. Eleven diagnostic tests cover strict existing-stage acceptance, a hypothetical reported-shaped 86-column variation remaining denied, benign extra fields, precise object/default/FK properties, privacy/error redaction, composite object counts, CLI exit behavior, and the current migration caller refusing the unknown source before any artifact batch. That hypothetical fixture is not a replacement for the actual report.

Migration artifact consistency passed and no contract, migration SQL, exporter query, runtime admission/authorization, feature gate, dependency/lockfile or UI file changed. Browser suites were not rerun for this offline-tool/documentation change; the earlier Milestone 1 browser evidence is historical. The refreshed production audit still reports two high findings. No live/native SQL connection, DDL or database record change occurred.
