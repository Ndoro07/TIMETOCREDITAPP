# Save Group Session (existing reviewed schema)

This is the simple, opt-in classroom Save Session implementation for the **exact**
reviewed `desktop-participants-v1` SQL Server schema. It uses tables that
already exist. **No migration or table alteration is required.**

The authenticated Volunteer opens **Sessions → Create Group Session**,
selects one of their own registered libraries, one of their approved services,
and one or more approved unassigned requests. They choose an existing start
and end Timeslot, title, date, platform, HTTPS meeting link, and optional note.
Once saving is enabled, **Create Session** posts the entire group to
`POST /api/volunteer/sessions`.

A successful save creates **one** `Online_sessions` record with
`status_id=1` (Scheduled) and one
`Session_participants(SESSION_ID, REQUEST_ID)` record per selected learner.
The session then appears in **My Sessions** and eligible learners' own
session lists according to existing role/library/link security rules.

## Activate deliberately in a local checkout

The default remains **preview-only**. The advanced Phase 7 flags and the
unreviewed procedure/migration proposals remain disabled.

Choose the intended SQL Server instance first. Do not inadvertently leave
`DB_INSTANCE=P7COPY` set when expecting the working `SQLEXPRESS` database.

In the project's private `.env` (never GitHub), add:

```dotenv
SESSION_CREATION_MODE=existing-schema
```

Or set it **for this PowerShell process only** before `npm.cmd start`:

```powershell
$env:SESSION_CREATION_MODE = "existing-schema"
npm.cmd start
```

Restart Node, sign in as an existing Volunteer, and navigate to
**Create Group Session**. A compatible instance with the proper SQL write
permissions now offers **Create Session** instead of **Validate Session Plan**.

Unset the variable or remove that line, then restart the server to return
to preview-only mode. No environment variable enables credit posting,
attendance, or automatic completion. The server refuses creation if the
database's exact SQL Server metadata does not match the reviewed schema.

## Transaction and access rules

- A serializable SQL Server transaction holds the same application-wide
  write lock used by the application's other protected writes.
- Server-side verification repeats the exact metadata stage, request status,
  service status, Volunteer owner, registered library, and learner membership
  conditions inside the transaction; browser IDs never confer authority.
- It checks that no selected request was assigned previously and screens
  linked sessions belonging to the Volunteer or selected learners for
  overlapping schedules.
- A matching already-linked group and identical stored session fields is
  treated as a retry without another INSERT. Different or partial
  assignments are rejected. There is **no durable operation-key ledger**;
  this basic implementation is not equivalent to the future fully managed
  scheduling writer. Multiple independent writers outside this application's
  transaction/locking convention are not supported.
- Every inserted field is length-checked and checked for round-trip encoding
  in the reviewed `SQL_Latin1_General_CP1_CI_AS` collation before insertion.
- It uses explicit SQL parameters and SQL Server-generated session identity.
  Insert failures roll back the transaction, including the participant links.
- This does not verify learner attendance, award/transfer time credits,
  update requests, or create meeting URLs.

## Current limitations

The existing schema has no durable idempotency-key table, and there is no
session edit/delete workflow. A session with different submitted details
cannot reuse an already assigned request; make any corrections through a
separately reviewed workflow. Do not describe linked requests as attendance.

The advanced execute-only stored-procedure writer remains a separate
unapproved feature; this local classroom mode uses the existing connection's
table permissions. Keep SQL Server access limited to trusted local project
operators and never expose the database or Node process to the internet.

This branch introduces no changes to `backend/config/phase7.js`,
`backend/config/session-writer-approval.js`, any migration, or the original
submission checkout. Test isolated changes on P7COPY first if convenient,
but no further database setup is needed to use the form on a reviewed
existing-schema database.
