# Attendance confirmation and time-credit settlement

This is a **classroom workflow** for the **original reviewed**
`desktop-participants-v1` SQL Server schema. No migration or new table is
required. It is separate from creating or completing a session.

**Nothing is activated by merging or pulling the code.** Real credit transfers
are disabled by default and require the explicit server configuration below.

## Existing database fields

- `Session_participants(SESSION_ID,REQUEST_ID)` connects each request to its session.
- `Service_requests(request_id,service_id,luid,...)` identifies a learner.
- `Services(service_id,vlid,time_credit,...)` defines one service's credit value.
- `Libraryusers_libraries(llid,luid,library_id,credit_balance)` stores the
  individual learner's balance **at the service's library**.
- `Volunteers_libraries(vlid,library_id,credit_balance)` stores the
  Volunteer balance **at that same library**.
- `Transactions(transaction_id,request_id,credit_amount,transaction_date,
  ttid,operator_id,status_id)` provides request-scoped accounting.
- `Online_sessions.status_id` is 6 when Completed, or 8 after processing.
- `Transaction_types` must contain exactly the uniquely identifiable
  `Earned=1` and `Spent=2` values confirmed by the user.
- `Statuses` must have the unique reviewed `Completed=6` and
  `Credits Processed=8` names; the application rejects missing or
  inconsistent values.

## Librarian workflow

1. Complete a session normally. That first step records no attendance or credits.
2. Open **Sessions → Session Reports → Review Credits** for a Completed session.
3. Review the learner names, linked approved requests, the service's credit
   value and the current learner/Volunteer membership balances.
4. With processing enabled, choose **Present** or **Absent** for **every**
   linked learner. The form does not preselect any attendance.
5. Explicitly acknowledge the credit transfers, then press **Process Credits**.

After a successful one-transaction commit:

- For **each learner marked Present**: their library-specific balance goes
  down by `Services.time_credit`, a positive-valued `Spent` transaction
  (`ttid=2`) is inserted for that request, and a positive-valued `Earned`
  transaction (`ttid=1`) is inserted for the same request and same amount.
  The transaction type determines debit vs credit; both logged amounts
  are positive.
- The Volunteer at this library earns that amount for **each Present learner**.
- Absent learners are not charged and yield no transactions.
- The same SQL transaction changes `Online_sessions.status_id` to 8,
  the reviewed **Credits Processed** state. A repeated request then fails
  with 409 without posting any new credits.
- The transaction date and the actual Librarian operator ID are recorded.
- There is no manual credit-amount input; the server reads the service value.

**Example:** A 2-credit group session with two Present learners transfers
2 from each learner and credits 4 to the Volunteer. If one learner is Absent,
only one Spent and one Earned entry is created and the Volunteer earns 2.

## Safety rules

The server:

- Requires the authenticated Librarian assigned to the session's library.
- Rechecks the reviewed schema and whole-session role/membership/approved
  request link path in the SAME serializable write transaction.
- Uses the application's exclusive SQL Server `sp_getapplock` also used by
  the other write paths; simultaneous app requests cannot both settle.
- Rejects unknown, duplicate, missing, altered or mixed-library requests
  and rejects a request being selected twice.
- Requires explicit boolean Present/Absent for all linked requests.
- Requires at least one Present learner; a no-show is not automatically
  treated as credits processed. Use a separately approved no-show workflow.
- Blocks existing transaction history on **any linked request**, not only
  a matching type; this fails closed if the request may have been settled
  before or used in older accounting records.
- Rejects zero/negative/inconsistent service credits, insufficient/unknown
  learner balances, negative/unknown Volunteer balance or integer overflow.
- Updates learner balances, transaction rows, Volunteer balance and session
  state together; **all** writes roll back on any failure.
- Never accepts a user-supplied operator ID, credit amount, status ID,
  session state or membership ID.

This duplicate-posting protection covers writes made through this application,
which share its SQL Server application lock. The original database has **no
unique request/type settlement index**; writes made directly by unrelated
software could bypass the application's lock and require separate controls.

## Important attendance-audit limitation

The original schema has NO standalone attendance column or table.
This workflow takes a one-time **Librarian-attested** Present/Absent decision
at processing time. After a successful settlement, Present learners can be
reconstructed from matching Earned and Spent transaction rows on requests
for a status-8 session. Uncharged learners were declared Absent for that
processing operation.

**It does not preserve an independent immutable audit of individual Absent
decisions or evidence such as online-join logs**, and does not certify whether
the learner actually attended. If you need auditable attendance reviews,
correction history, or third-party payment reconciliation, an additive
attendance/settlement ledger should be designed and migrated separately.
Do not misrepresent existing request links as verified attendance evidence.

The existing Library User and Volunteer *credit balance* pages already use
their library-specific membership rows, so changed balances will be visible.
However, their transaction-history pages remain guarded as unavailable by
the current code: the original Transactions table has no direct membership
account ID or signed ledger. More work is needed to make role-specific
transaction history verifiably safe without overstating the original schema.

## Enable only after reviewing the deployment target

In your project directory on Windows PowerShell, deliberately choose the
**disposable** instance for first exercises:

```powershell
$env:DB_SERVER="SAVAGEZA"
$env:DB_INSTANCE="P7COPY"
$env:DB_NAME="TIMETOCREDITDB"
$env:SESSION_COMPLETION_MODE="existing-schema"
$env:CREDIT_SETTLEMENT_MODE="existing-schema"
npm.cmd start
```

This will use real database writes when the Librarian confirms Process Credits.
**Do not enable it on the original `SQLEXPRESS` until the feature has been
reviewed and exercised using sample learner balances on the copy.**
We have not executed any native SQL Server settlement from this development
environment.

To disable again: stop Node, remove the PowerShell `CREDIT_SETTLEMENT_MODE`
variable with `Remove-Item Env:CREDIT_SETTLEMENT_MODE -ErrorAction SilentlyContinue`,
then restart. The private `.env` must not set that mode.

Credit settlement is distinct from `SESSION_CREATION_MODE` and
`SESSION_COMPLETION_MODE`, both of which retain their existing behaviour.

## Before merging for submission

Use the suite's isolated credit-settlement tests, and verify the real
SQL Server operation once on a disposable copy with 1 Present, 1 Absent,
proper balances, a repeat attempt and a fresh read of transaction history.
Confirm whether Statuses ID 8 has the accepted "Credits Processed" name.

Neither a schema update nor a copy-to-original database restore is part
of this feature. All original user data stays untouched until the original
app is deliberately configured and a Librarian actually submits a settlement.
