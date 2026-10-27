# Phase 8 — Working Attendance and Time Credits (development branch)

**Status: implemented in code; NOT DEPLOYED to the user's original database.**
Do not claim live credit processing is enabled. This feature is independent of the
existing Save Session and Complete Session switches. Without the two reviewed
Phase 8 tables, everything that currently works in the original project should
remain available, while attendance and credit-processing actions stay closed.

## Approved accounting rule

For every completed group session, after the Librarian confirms which Library
Users actually attended:

- A **Present** learner spends **Services.time_credit** from that learner's
  membership in the session's library.
- The Volunteer earns that amount for each **Present** learner, credited to
  the matching Volunteer membership in the same library.
- An **Absent** learner spends 0 credits and contributes 0 to the Volunteer.
- For example, a 2-credit service with 2 Present learners debits 2 from each
  learner and credits 4 to the Volunteer. No one is charged merely for an
  approved request, a displayed session, or a clicked meeting link.

The original database's \`Transaction_types\` records have been populated by
the user: \`ttid=1\` Earned and \`ttid=2\` Spent. All amounts stored in
\`Transactions.credit_amount\` are positive. The transaction's \`ttid\` determines
whether it is a debit or credit.

## App features implemented

Librarian (Operator) → **Sessions → Session Reports** → completed session →
**Review Credits**:

1. With attendance processing available, the panel opens the **Attendance &
   Time Credits** view.
2. Shows each participant, approved request, Present/Absent/Unknown,
   the session's library, current library-specific balances, and potential
   charge/earning totals.
3. Before any accounting exists, the assigned Librarian must choose
   **Present** or **Absent** for **every** learner. No choices are preselected.
4. **Save Attendance** stores the complete decision set with Librarian ID
   and UTC timestamp. Repeated identical submissions are no-ops; any attempt
   to edit or override a prior decision is rejected.
5. **Process Time Credits** becomes available only when all attendance is
   confirmed, credits are valid, all Present learners have enough balance,
   all settlement tables are compatible and there is no previous partial
   settlement. An explicit confirmation dialog explains the transfer.
6. Posting uses a **single serializable SQL Server transaction**, checking the
   exact reviewed schema, authenticated Librarian's library, session status,
   all participant/request/service/role bindings, attendance, real membership
   balances and transaction types. It holds the same exclusive app write lock
   as the other write workflows.
7. For each Present participant it debits the correct \`llid\` account, credits
   the correct \`vlid\` account, writes **one Spent and one Earned**
   \`Transactions\` record, and records a unique ledger settlement referencing
   those transaction IDs. An exception rolls all effects back.
8. Duplicate/partial settlements, missing/mismatched memberships, insufficient
   balance, overflow, and multiple linked requests from the same learner
   are refused rather than double-charged.
9. Library Users can see their own **Spent** transaction history; Volunteers
   can see their own **Earned** history, tied directly to the actual
   settlement ledger and their own registered-library membership.

This does not add a verified **My Joined Sessions** page; a recorded absence or
presence is an attendance fact only after explicit Librarian confirmation.
The existing user interface and status controls for creating and completing
sessions are retained.

## Database changes required (NOT AUTOMATIC)

### When an earlier version of the two tables already exists

If the P7COPY tables already have `participant_id` as each table's
primary key, **do not execute the CREATE TABLE script again**.
Run the read-only row counts first. If **both tables are empty**,
`scripts/proposals/phase8-convert-existing-keys-P7COPY-only.sql`
can convert those two existing tables to independent `attendance_id`
and `settlement_id` `IDENTITY(1,1)` primary keys, preserve the remaining
columns/FKs, and establish unique one-to-one foreign keys.

This conversion script is restricted to the marked `SAVAGEZA\P7COPY`
instance, executes in one transaction with a shared exclusive app lock
and no `GO` separators, and refuses to proceed if either table contains
records, already has an identity key, or contains unexpected FK dependencies.
The script does **not** drop either table or erase records.

If either table contains rows, **stop** and plan a separate reviewed
data-preserving conversion; do not delete the records to make it run.
Do not apply the P7COPY conversion to the original `SQLEXPRESS` instance.
The reviewed original \`desktop-participants-v1\` schema has no attendance
confirmation and no participant/session identity in its transaction history.

A proposed, additive SQL Server migration is kept in:

\`scripts/proposals/phase8-attendance-settlement-P7COPY-only.sql\`

**Do not execute this automatically and do not run it against the original
database.** It is intentionally guarded for disposable
\`SAVAGEZA\P7COPY\` **only**, with the existing disposable marker, and
requires a separate approval for any DDL even on the copy.

It adds exactly:

- `dbo.Session_attendance(attendance_id IDENTITY PK, participant_id UNIQUE FK,
  attended BIT, confirmed_by_operator_id FK, confirmed_at_utc)`
- `dbo.Session_credit_settlements(settlement_id IDENTITY PK,
  attendance_id UNIQUE FK, spent_transaction_id UNIQUE FK,
  earned_transaction_id UNIQUE FK, llid FK, vlid FK,
  credit_amount, operator_id FK, processed_at)`

Both tables have their **own automatically generated primary key**. The
`Session_attendance.participant_id` foreign key references the existing
`Session_participants.PARTICIPANT_ID`, while the
`Session_credit_settlements.attendance_id` foreign key references
`Session_attendance.attendance_id`. Both connecting columns are **UNIQUE**
to prevent duplicate attendance or double processing. Neither identity
needs to be typed in by a Librarian. No existing table is replaced.
The exact reviewed metadata contract is
\`backend/database/contracts/attendance-extension.js\`. It rejects
unexpected columns/indexes/FKs/constraints or tables; all existing
session and role-based paths may continue to recognize the corresponding
additive extension as their preexisting reviewed participant schema.
Phase 8 accounting *specifically requires* the new exact extension and
does not run on the original old shape. A mismatch denies access.

The new attendance route \`GET /api/operator/sessions/:id/accounting\` and the
two write endpoints
\`POST /api/operator/sessions/:id/attendance\` and
\`POST /api/operator/sessions/:id/process-credits\`
are additionally gated by **SESSION_ACCOUNTING_MODE=existing-schema**.
This switch remains **OFF by default**. The app will not auto-create the
tables, change credit balances, or migrate anything at startup.

Do not set this option in the original \`.env\` yet.
After separate user approval of an exact migration, validation of real
native SQL Server metadata, and a successful disposable-copy attendance
and settlement run, the migration needs a deliberate, new, original-instance
deployment script that validates server/database identity and preserves all
existing records. The original submission branch should not be advanced
to an unverified migration by a force reset.

## Lecturer-friendly settlement FK and transaction types

The settlement's simplified columns are:
`settlement_id` (PK identity), `attendance_id` (unique FK),
`spent_transaction_id` (unique FK), `earned_transaction_id` (unique FK),
`llid` (FK to `Libraryusers_libraries.llid`), `vlid`
(FK to `Volunteers_libraries.vlid`), `credit_amount`,
`operator_id` (FK to `Operators.operator_id`), and `processed_at`.

**The two transaction IDs MUST remain separate in the backing table:**
one settlement creates one Spent transaction and one Earned transaction,
each with a distinct `Transactions.transaction_id`. Replacing both with
one `ttid` would lose their identities and make reliable audit and
duplicate-settlement protection impossible. The real `Transactions.ttid`
remains a single FK to `Transaction_types.ttid` (Earned = 1, Spent = 2).
No `ttid` column is added to the settlement table.

For the lecturer, the guarded
`scripts/proposals/phase8-lecturer-credit-report-view-P7COPY-only.sql`
creates/replaces `VW_SESSION_CREDIT_REPORT` with **one `ttid` and
one `transaction_id` column per displayed row**. It shows two rows per
settlement, a Spent learner row and an Earned Volunteer row, reading
`Transactions` and `Transaction_types` directly. No duplicate
transactions are created. A session with no settlement yet has no rows
in the report.

### Migrating an existing P7COPY settlement table

**Do not run the CREATE TABLE proposal or the prior key conversion again.**
Stop the P7COPY Node server (Ctrl+C). On the marked disposable
`SAVAGEZA\\P7COPY` test database only, run
`scripts/proposals/phase8-rename-settlement-columns-P7COPY-only.sql`.
It renames `learner_llid`→`llid`, `volunteer_vlid`→`vlid`,
`processed_at_utc`→`processed_at`, and (if still needed)
`processed_by_operator_id`→`operator_id`.

The renaming script is transactional, checks the exact server/database
marker and FK relationships, handles the already-renamed `operator_id`,
preserves any existing settlements, IDs, audit rows and balances,
and rejects dependent SQL objects that might break.
**Do not also execute the older single-field operator rename script.**
If `VW_SESSION_CREDIT_REPORT` already exists and a rename is required,
the migration deliberately stops. Review that view's dependencies first;
do not manually DROP it merely to make the migration pass.

After the guarded renames, pull the updated branch in VS Code,
run `npm.cmd run preflight:attendance-copy -- --read-only` with
`PHASE8_READONLY_COPY_PREFLIGHT` and P7COPY connection variables set,
then execute the lecturer-report view script.
Do not restart Phase 8 credit processing if the native read-only
preflight fails. No changes have been applied to the original
`SAVAGEZA\\SQLEXPRESS` database.

## Before testing the application against the disposable copy

First confirm the existing tables' foreign keys and primary keys in SSMS.
Then use the separately gated, strictly READ-ONLY preflight in PowerShell.
The preflight **never inserts, updates, deletes, or changes balances**.

```powershell
cd C:\Users\ndlov\TIMETOCREDITAPP
git status --short
git fetch origin
git switch -c inf3-attendance-test origin/phase-8-attendance-and-credit-implementation
$env:DB_SERVER='SAVAGEZA'
$env:DB_INSTANCE='P7COPY'
$env:DB_NAME='TIMETOCREDITDB'
$env:PHASE8_READONLY_COPY_PREFLIGHT='I_APPROVE_READ_ONLY_ATTENDANCE_COPY_PREFLIGHT'
npm.cmd run preflight:attendance-copy -- --read-only
```

If `git status --short` shows local changes, preserve them before switching
branches. If the local test branch already exists, do not recreate it.
The read-only check validates the actual P7COPY server and the disposable
marker; verifies exact SQL Server schema, Completed/Credits Processed
statuses, Earned/Spent types 1/2, and counts of attendance, settlements,
and completed sessions. If it refuses access, **do not enable the writer**.

Do not set `SESSION_ACCOUNTING_MODE=existing-schema` until this verification
passes and a subsequent native SQL Server test plan is reviewed.
## Validation

- Added \`test/session-attendance-settlement.test.js\`: exact metadata
  admission and refusal, Present/Absent persistence, replay, credit amounts,
  insufficient funds, duplicate learner protection, rollback on an injected
  settlement failure, and role/disabled-mode denial.
- Added \`test/credit-ledger-history.test.js\`: personal transaction history
  isolation for Volunteer/Library User, exact membership linkage and
  refusal of older schemas.
- JavaScript syntax checks and a mock-driver exercise can be done without
  connecting to SQL Server. **These are not a substitute for native SQL
  Server tests** before enabling real payments.

If an existing original session has already been completed, that does NOT
automatically mark its participants Present. Its attendance starts Unknown
until explicitly saved by the Librarian through this new workflow.
