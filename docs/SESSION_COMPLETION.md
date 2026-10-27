# Librarian Session Completion (existing-schema mode)

This feature is a **separate** opt-in status-only workflow, built on top of
group-session creation. It is not an attendance or time-credit feature.

## Workflow

1. Volunteer schedules a session; approved learners see it in their library.
2. After the scheduled end time in **South African time (UTC+02:00)**, the
   Librarian assigned to that library opens **Sessions → Session Reports**.
3. For eligible Scheduled/Live sessions, the **Complete Session** button
   appears. The Librarian acknowledges the difference between completing
   the session and confirming attendance/awarding credits.
4. The server reauthorizes the same complete participant/service/library
   relationship used by all existing session readers, checks all linked
   requests/services are still eligible, and atomically changes only
   `Online_sessions.status_id` from Scheduled (1) or Live (2) to Completed (6).
5. The session remains visible in existing session lists as Completed,
   but learner join links are no longer offered.
6. Repeating completion on the same authorized session returns an
   already-completed result, not another update.

No new tables, migrations, foreign keys or extra statuses are created.

## Opt-in

Session completion is disabled by default, regardless of whether session
creation has been enabled. In a *private, local* `.env` or the PowerShell
process starting Node, set:

```powershell
$env:SESSION_COMPLETION_MODE = "existing-schema"
npm.cmd start
```

Use the correct SQL Server target: `DB_SERVER=SAVAGEZA`,
`DB_INSTANCE=SQLEXPRESS`, `DB_NAME=TIMETOCREDITDB` for the original,
or `DB_INSTANCE=P7COPY` for the disposable copy. The app does **not**
switch databases automatically; check the active connection before
allowing real writes.

To disable completion again, remove the private `.env` setting (if set)
and unset the PowerShell environment variable, then restart Node:

```powershell
Remove-Item Env:SESSION_COMPLETION_MODE -ErrorAction SilentlyContinue
npm.cmd start
```

The server's exact `desktop-participants-v1` schema guard must pass.
The currently authenticated account must be a Librarian/Operator for
the matching library; all participant, service, role and membership
relationships are verified inside a serializable transaction with the
same exclusive application write lock as the existing application writes.
Changing a session ID in the browser cannot grant access to another
library's session. A session with incomplete or ambiguous links is refused.

The server rejects attempts to complete a future session, invalid
time/date, missing/duplicate status definitions, a session that was
cancelled/rejected/processed, stale database schema and concurrent updates.

## Credit and attendance safety boundary

**Completed means a Librarian changed the lifecycle status of an ended
session.** The system does not automatically verify which learners
attended. This operation does not:
- insert or update `Transactions`;
- change `credit_balance` in either membership table;
- change request status;
- award certificates or credit units;
- modify meeting links, notes or session participants.

Attendance confirmation and credit processing require their own
explicit workflows, approval rules and duplicate-posting safeguards.
They will be designed as separate features.

## Validation limits

The branch includes isolated fake-SQL tests for eligible transitions,
already-completed replay, rejection of future/wrong-library/unreviewed
sessions, and denial of any caller-submitted credit/status fields.
No native SQL Server write was executed by the assistant; the user
should review and exercise this on their approved project database
before relying on it.
