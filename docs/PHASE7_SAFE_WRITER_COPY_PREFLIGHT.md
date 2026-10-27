# Phase 7 — Safe next step toward Save Session

## Status: preflight only, NO session-writer activation

The Volunteer **Create Group Session** page successfully validates live plans and shows a preview. **Validate Session Plan never inserts a session.** Draft PR #19 adds conflict screening for the Volunteer and selected learners.

The next milestone is **native SQL Server proof on a separate, disposable restored test instance**. The production writer is still blocked by:

- A proposal using synthetic fixture metadata instead of an independently reviewed target schema.
- A deliberately nondeployable proposal migration (the SQL batch begins with `THROW`).
- No completed native restored-copy migration, separate-connection race, permissions or rollback tests.
- No separately authorized DDL/production activation. Phase 7 session/attendance/credit gates remain false.

Do not edit `backend/config/phase7.js` or `backend/config/session-writer-approval.js`, run proposal SQL against your live database, or use an environment switch to bypass a guard.

## Before a copy exists

Run ONLY the offline tests for the new preflight:

```powershell
cd C:\Users\ndlov\TIMETOCREDITAPP-compat
node --test test/writer-copy-preflight.test.js
npm.cmd run check
npm.cmd test
```

These tests use fake SQL drivers and in-memory metadata; **they do not connect to SQL Server**.

## Prepare an isolated disposable database

1. Preserve the working live SQL Server instance and your submission folder. Make and verify an ordinary backup of `TIMETOCREDITDB` using SQL Server Management Studio. Keep the backup in a private, access-restricted location; it may contain usernames, personal records and password hashes. Do not upload it to GitHub or this chat.
2. Install or use a **completely separate SQL Server test instance**, preferably on a test machine or VM. On the same computer, a separately installed named instance can work if it has a different instance name; never use the original live instance. The known live instances `SAVAGEZA\SQLEXPRESS` and `LAPTOP-PK6NTIG6\SQLEXPRESS` are forbidden. Do **not** restore into the live instance, overwrite your existing `TIMETOCREDITDB`, or use an alternate database name within the live instance as a substitute.
3. Restore the backup **only on that separate instance**, using database name `TIMETOCREDITDB`; verify the actual SQL Server instance name with `SELECT CONVERT(nvarchar(128),SERVERPROPERTY('ServerName'))` in SSMS and confirm no live source is being addressed.
4. On the restored **copy only**, add this database-level marker. Replace the entire placeholder with the exact server name from step 3. This writes a marker on the copy but does not modify any application rows. DO NOT execute it on the working database:

```sql
USE [TIMETOCREDITDB];
DECLARE @expected nvarchar(128) = N'REPLACE_WITH_SEPARATE_COPY_SERVER\\INSTANCE';
DECLARE @actual nvarchar(128) = CONVERT(nvarchar(128),SERVERPROPERTY('ServerName'));
IF @expected LIKE N'REPLACE_%'
   OR @actual <> @expected
   OR LOWER(@actual) IN (N'savageza\\sqlexpress',N'laptop-pk6ntig6\\sqlexpress')
   OR DB_NAME() <> N'TIMETOCREDITDB'
   THROW 51000, 'Not a confirmed isolated copy: nothing was marked.', 1;
IF EXISTS (SELECT 1 FROM sys.extended_properties
           WHERE class=0 AND name=N'TIMETOCREDITAPP_DISPOSABLE_COPY')
   THROW 51000, 'Copy marker already exists. Review it first.', 1;
EXEC sys.sp_addextendedproperty
   @name=N'TIMETOCREDITAPP_DISPOSABLE_COPY',
   @value=N'desktop-session-writer-disposable-v1';
```

5. In a **new, separate PowerShell window**, set configuration for **the isolated copy**, not the live server. Replace `TEST-SQL-COPY` and `SQLEXPRESSCOPY` with the actual separate instance. Keep your original `.env` unchanged.

```powershell
cd C:\Users\ndlov\TIMETOCREDITAPP-compat
$env:DB_SERVER = "TEST-SQL-COPY"
$env:DB_INSTANCE = "SQLEXPRESSCOPY"
$env:DB_NAME = "TIMETOCREDITDB"
$env:PHASE7_COPY_SERVER = "$env:DB_SERVER\$env:DB_INSTANCE"
$env:PHASE7_READONLY_COPY_PREFLIGHT = "I_APPROVE_READ_ONLY_DISPOSABLE_COPY_PREFLIGHT"
npm.cmd run preflight:writer-copy -- --read-only
```

**The command is strictly read-only:** it first refuses missing opt-in, known live server names, mismatched configured/expected server name or missing database. Only after that does it connect and execute SELECT statements against server identity, the disposable marker and SQL Server system metadata. It requires exactly `desktop-participants-v1`, including indexes, foreign keys, defaults, collation and visibility.

Success states only **the copy's metadata is ready for further review**. It does **not** authorize migration, session inserts, attendance, credit transfers or deployment.

If the separate SQL Server instance does not yet exist, **stop before step 4**. A backup alone does not make your current `TIMETOCREDITDB` a safe rehearsal target. A future isolated SQL writer test will require explicit, separate permission and completed review of the target schema, SQL migration and least-privilege execution path.

## Developer safety checks

- The preflight is not imported by the server or browser; ordinary `npm start` and `npm test` never run it against SQL Server.
- It requires a distinct `PHASE7_READONLY_COPY_PREFLIGHT` phrase; this phrase does **not** set `PHASE7_WRITER_COPY_TESTS` or enable native writer tests.
- Failures are generic and do not print server details, credentials or raw SQL definition metadata.
- If you have only your live SQL Server instance, it is fine to stop at offline tests and leave Save Session unavailable until the copy has been set up.
- Do not commit `.env`, the private metadata export or a SQL backup; the original `TIMETOCREDITAPP` submission checkout remains untouched.
