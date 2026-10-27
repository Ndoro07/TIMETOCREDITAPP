# Phase 8 — Attendance and Credit Settlement: Additive Schema Proposal

**Status: earlier design note, superseded by the newer, verified-scope development work in PR #27. Do NOT execute these examples.** This document does not perform
SQL Server writes, change the user's database, or enable application features.

## Why a schema addition is required

The reviewed `desktop-participants-v1` database has
`Session_participants(PARTICIPANT_ID,SESSION_ID,REQUEST_ID)`. A link is
not proof that the learner attended. The existing `Transactions` table
also has no session or participant ID, so it cannot by itself enforce
"one debit/credit pair per attended participant" across retries.

Users have confirmed `Transaction_types`: **Earned=1, Spent=2**.
These are lookup IDs only, not credit transfers.

## Proposed additions (do not run without separate approval)

The following illustrative SQL is a **migration proposal**, not a deployment
script. It must be tested against the disposable SQL Server copy and its exact
post-migration metadata reviewed before any real database changes.

```sql
-- PROPOSED new table for immutable librarian attendance confirmation.
CREATE TABLE dbo.Session_attendance (
    attendance_id INT IDENTITY(1,1) NOT NULL,
    participant_id INT NOT NULL,
    attended BIT NOT NULL,
    confirmed_by_operator_id INT NOT NULL,
    confirmed_at_utc DATETIME2(0) NOT NULL,
    CONSTRAINT PK_Session_attendance PRIMARY KEY (attendance_id),
    CONSTRAINT UQ_Session_attendance_participant UNIQUE (participant_id),
    CONSTRAINT FK_Session_attendance_participant
        FOREIGN KEY (participant_id)
        REFERENCES dbo.Session_participants(PARTICIPANT_ID),
    CONSTRAINT FK_Session_attendance_operator
        FOREIGN KEY (confirmed_by_operator_id)
        REFERENCES dbo.Operators(operator_id)
);

-- PROPOSED unique settlement ledger: one settlement per participant.
CREATE TABLE dbo.Session_credit_settlements (
    settlement_id INT IDENTITY(1,1) NOT NULL,
    attendance_id INT NOT NULL,
    spent_transaction_id INT NOT NULL,
    earned_transaction_id INT NOT NULL,
    learner_llid INT NOT NULL,
    volunteer_vlid INT NOT NULL,
    credit_amount INT NOT NULL,
    processed_by_operator_id INT NOT NULL,
    processed_at_utc DATETIME2(0) NOT NULL,
    CONSTRAINT PK_Session_credit_settlements PRIMARY KEY (settlement_id),
    CONSTRAINT UQ_Session_settlements_attendance UNIQUE (attendance_id),
    CONSTRAINT UQ_Session_settlements_spent UNIQUE (spent_transaction_id),
    CONSTRAINT UQ_Session_settlements_earned UNIQUE (earned_transaction_id),
    CONSTRAINT FK_Session_settlements_attendance
        FOREIGN KEY (attendance_id)
        REFERENCES dbo.Session_attendance(attendance_id),
    CONSTRAINT FK_Session_settlements_spent
        FOREIGN KEY (spent_transaction_id)
        REFERENCES dbo.Transactions(transaction_id),
    CONSTRAINT FK_Session_settlements_earned
        FOREIGN KEY (earned_transaction_id)
        REFERENCES dbo.Transactions(transaction_id),
    CONSTRAINT FK_Session_settlements_learner
        FOREIGN KEY (learner_llid)
        REFERENCES dbo.Libraryusers_libraries(llid),
    CONSTRAINT FK_Session_settlements_volunteer
        FOREIGN KEY (volunteer_vlid)
        REFERENCES dbo.Volunteers_libraries(vlid),
    CONSTRAINT FK_Session_settlements_operator
        FOREIGN KEY (processed_by_operator_id)
        REFERENCES dbo.Operators(operator_id)
);
```

Neither table is a replacement for existing records. Completed sessions retain
their current links. Every previously completed session starts with **unknown**
attendance, not automatically Present.

## Application flow

1. Librarian selects a Completed session in their assigned library.
2. The application lists the *currently verified* participant records.
3. The Librarian explicitly marks **Present** or **Absent** for each participant,
   then confirms all choices.
4. One serializable SQL transaction re-checks the entire-session library,
   service, volunteer, learner membership, session status and participant set,
   takes the same exclusive application write lock, and inserts exactly one
   `Session_attendance` row per participant. Repeated identical confirmation
   may be a no-op; conflicting re-confirmation requires separate correction
   administration. The code must never infer attendance from a Join link.
5. After confirming attendance, the Librarian may review charges only for those
   marked Present. The proposed policy is to debit each attending Library User
   by `Services.time_credit` and credit the Volunteer the same amount **for
   each attendee**; Absent participants have no credit movement. Verify this
   business rule with the project owner before implementation.
6. Before posting, one transaction rechecks session completion, attendance,
   library-specific memberships and sufficient balances. It creates the
   Spent (2) and Earned (1) transaction rows, updates the correct `llid` and
   `vlid` balances, and inserts the matching settlement ledger row. It is
   all-or-nothing; no partial balances or transaction pairs.
7. The UNIQUE participant_id/attendance_id foreign keys prevent duplicate attendance and double settlement; existing ledger rows
   are recognized before any charges are applied.

## Required migration and safety review before any activation

- Confirm the exact intended credit accounting policy and treatment of
  learners who do not have sufficient balances.
- Back up the original database; **do not restore a copy over it**.
- Prepare a separate guarded additive migration for the chosen instance;
  validate the exact server identity and database name before every DDL action.
- Apply first only to the expressly disposable P7COPY environment.
- Re-export SQL Server metadata, review new columns, named constraints, FKs,
  checks, and update the application's strictly matched schema contract.
  The existing `desktop-participants-v1` exact guard will reject any
  unrecognized table or index additions. **Do not execute the above DDL on the
  original while the running app still only recognizes the old schema.**
- Implement and verify authorized attendance writes, retries and credits
  against the new exact reviewed schema. Test insufficient funds, role
  isolation, partial failures, simultaneous duplicate submissions, and
  inability to infer attendance.
- Only after that, deliberately deploy an approved copy of the migration on
  `SAVAGEZA\SQLEXPRESS` and activate the distinct attendance and settlement
  feature flags. No approval is implied by this proposal.

The current PR is **not** the attendance UI or credit processing implementation.
It establishes a concrete, reviewable, additive database shape so those two
features can be built without abusing existing `Transactions` or
`Session_participants` fields.

**Authoritative current SQL**: See the single-batch guarded test-copy proposal in `scripts/proposals/phase8-attendance-settlement-P7COPY-only.sql` on the `phase-8-attendance-and-credit-implementation` branch. Never run both script variants.
