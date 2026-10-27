# Librarian credit and attendance workflow — first working step

## Database reference categories confirmed by user

On the original `SAVAGEZA\SQLEXPRESS` / `TIMETOCREDITDB`:

| ttid | type_name |
| --- | --- |
| 1 | Earned |
| 2 | Spent |

The production SQL Server schema already includes:

- `Online_sessions(session_id,session_date,start_time,end_time,...,status_id)`
- `Session_participants(PARTICIPANT_ID,SESSION_ID,REQUEST_ID)`
- `Service_requests(request_id,service_id,luid,...)`
- `Services(service_id,time_credit,vlid,...)`
- `Libraryusers_libraries(llid,luid,library_id,credit_balance,...)`
- `Volunteers_libraries(vlid,volunteer_id,library_id,credit_balance,...)`
- `Transactions(transaction_id,request_id,credit_amount,transaction_date,ttid,operator_id,status_id)`

The session table has no direct request ID; **Session_participants** is the active
bridge. Historical `Sessions_meetings_backup` does not authorize access.

## What is now built

Librarian **Sessions → Session Reports → Review Credits**, available for
Completed (status ID 6) sessions.

`GET /api/operator/sessions/:id/credit-preview` uses the exact
`desktop-participants-v1` metadata guard and the existing entire-session
authorization CTE. The server verifies the authenticated Librarian's assigned
library and every participant's current approved request and membership under
a serializable read transaction. Other roles and cross-library session IDs
are denied.

It shows:

- Linked learners and requests (NOT certified attendance).
- Each linked learner's library-scoped balance and service time-credit value.
- Which learners currently have enough credits for a *hypothetical* charge.
- The Volunteer membership's current library-scoped credit balance.
- The maximum potential earning if **every** linked learner attended.
- Confirmation that transaction types are uniquely `Earned (1)` and
  `Spent (2)`.

It **never** inserts records, confirms attendance, debits/credits balances,
changes session/request status, or changes SQL Server structures.

## Why we cannot safely process credits yet

`Session_participants` has no `attended` or `attendance_confirmed` field,
and `Transactions` has no `session_id`. Reusing a request does not safely
identify an attended session, prove attendance, or prevent a double charge.
An additional auditable attendance and settlement record is needed.

Suggested next feature, **after deliberate review and separate approval of
a database change**, is a small, additive design:

1. Durable participant-level attendance decisions (Present or Absent), recorded
   by the assigned Librarian on a Completed session. Unconfirmed participants
   remain Unknown; never automatically infer Present from joining a link.
2. A unique settlement identity for each confirmed attended participant and
   session. Prevent the same participant's credit posting from being applied
   twice, even after a browser refresh or simultaneous requests.
3. A single SQL Server transaction that:
   - Rechecks session completion, library assignment, service ownership,
     requested and approved status, confirmed attendance, current balances
     and transaction types 1/2.
   - Creates matching Spent/Earned `Transactions` records and ties them to
     the durable settlement identity. Captures the actual operator.
   - Debits only the matching learner's library membership and credits only
     the matching Volunteer's library membership.
   - Rejects insufficient balance and overflow; rolls back all writes if any
     part fails. Idempotent unchanged retries must not double-post.
4. Role-scoped transaction history and already-processed outcome display.

**Credit model to confirm:** Proposed charge is one `Services.time_credit`
per *attended learner*, and the Volunteer earns the same number per attended
learner (a group with 2 attendees means 2 charges and 2 corresponding
earnings). No deduction for someone marked Absent. This is a proposal,
not an agreed accounting rule or a currently active implementation.

The exact schema metadata guard currently refuses unreviewed tables or
index changes: when we add attendance/settlement structures, both the
migration and reviewed metadata contract must be updated together. Never
manually alter the user's original database with an unreviewed script,
delete/recreate `Session_participants`, or overwrite any backup.

## Development branch scope

This step contains only the preview endpoint, Librarian UI action and
read-only tests. It has no new environment setting; the preview is available
on the same fully reviewed participant schema after code integration.
Librarians must complete a session first.

Attendance recording and live credit settlement are intentionally NOT
claimed as implemented in this branch.
