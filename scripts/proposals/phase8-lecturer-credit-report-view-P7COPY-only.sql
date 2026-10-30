-- P7COPY-ONLY lecturer report: ONE ttid and ONE transaction_id per displayed row.
-- Backing settlements still link the separate Earned and Spent transaction records.
-- No duplicate transactions are created; this view reads Transactions + Transaction_types.
USE [TIMETOCREDITDB];
SET NOCOUNT ON;
IF UPPER(CONVERT(nvarchar(128), SERVERPROPERTY('ServerName'))) <> N'SAVAGEZA\P7COPY'
  THROW 51100, 'STOP: Restricted to SAVAGEZA\P7COPY.', 1;
IF DB_NAME() <> N'TIMETOCREDITDB'
  THROW 51101, 'STOP: Wrong database.', 1;
IF NOT EXISTS (
  SELECT 1 FROM sys.extended_properties
  WHERE class=0 AND name=N'TIMETOCREDITAPP_DISPOSABLE_COPY'
    AND CONVERT(nvarchar(128),value)=N'desktop-session-writer-disposable-v1'
)
  THROW 51102, 'STOP: Test-copy marker missing.', 1;
IF OBJECT_ID(N'dbo.Session_credit_settlements',N'U') IS NULL
  THROW 51103, 'STOP: Settlement table missing.', 1;
IF COL_LENGTH(N'dbo.Session_credit_settlements',N'llid') IS NULL
  OR COL_LENGTH(N'dbo.Session_credit_settlements',N'vlid') IS NULL
  OR COL_LENGTH(N'dbo.Session_credit_settlements',N'operator_id') IS NULL
  OR COL_LENGTH(N'dbo.Session_credit_settlements',N'processed_at') IS NULL
  THROW 51104, 'STOP: First run the guarded settlement column-rename migration.', 1;
-- A single ledger settlement produces TWO report rows, identified by Transaction_type:
-- ttid=2 Spent (Library User), ttid=1 Earned (Volunteer).
-- Dynamic compilation allows the guards to run before view DDL (no GO).
DECLARE @view_sql nvarchar(max)=N'
CREATE OR ALTER VIEW dbo.VW_SESSION_CREDIT_REPORT
AS
SELECT
  sc.settlement_id AS settlement_id,
  os.session_title AS session_name,
  s.service_name AS service_name,
  l.library_name AS library_name,
  CONCAT(learner.first_name, CHAR(32), learner.last_name) AS library_user,
  CONCAT(volunteer_person.first_name, CHAR(32), volunteer_person.last_name) AS volunteer,
  sc.attendance_id AS attendance_id,
  sp.REQUEST_ID AS request_id,
  t.transaction_id AS transaction_id,
  t.ttid AS ttid,
  ty.type_name AS transaction_type,
  CASE WHEN t.ttid=2
    THEN CONCAT(learner.first_name, CHAR(32), learner.last_name)
    ELSE CONCAT(volunteer_person.first_name, CHAR(32), volunteer_person.last_name)
  END AS account_owner,
  t.credit_amount AS credit_amount,
  op.operator_id AS operator_id,
  CONCAT(operator_person.first_name, CHAR(32), operator_person.last_name) AS processed_by_librarian,
  sc.processed_at AS processed_at
FROM dbo.Session_credit_settlements AS sc
JOIN dbo.Session_attendance AS a ON a.attendance_id=sc.attendance_id AND a.attended=1
JOIN dbo.Session_participants AS sp ON sp.PARTICIPANT_ID=a.participant_id
JOIN dbo.Online_sessions AS os ON os.session_id=sp.SESSION_ID
JOIN dbo.Service_requests AS req ON req.request_id=sp.REQUEST_ID
JOIN dbo.Services AS s ON s.service_id=req.service_id
JOIN dbo.Libraryusers_libraries AS ul ON ul.llid=sc.llid AND ul.luid=req.luid
JOIN dbo.Library_users AS lu ON lu.luid=ul.luid
JOIN dbo.Persons AS learner ON learner.person_id=lu.person_id
JOIN dbo.Volunteers_libraries AS vl ON vl.vlid=sc.vlid
  AND vl.vlid=s.vlid AND vl.library_id=ul.library_id
JOIN dbo.Volunteers AS v ON v.volunteer_id=vl.volunteer_id
JOIN dbo.Persons AS volunteer_person ON volunteer_person.person_id=v.person_id
JOIN dbo.Libraries AS l ON l.library_id=ul.library_id
CROSS APPLY (VALUES
  (sc.spent_transaction_id,2),
  (sc.earned_transaction_id,1)
) AS link(transaction_id,required_ttid)
JOIN dbo.Transactions AS t ON t.transaction_id=link.transaction_id
  AND t.ttid=link.required_ttid
  AND t.request_id=req.request_id
  AND t.credit_amount=sc.credit_amount
JOIN dbo.Transaction_types AS ty ON ty.ttid=t.ttid
  AND LOWER(LTRIM(RTRIM(ty.type_name)))=
    CASE WHEN t.ttid=2 THEN N''spent'' ELSE N''earned'' END
JOIN dbo.Operators AS op ON op.operator_id=sc.operator_id
JOIN dbo.Persons AS operator_person ON operator_person.person_id=op.person_id;
';
EXEC sys.sp_executesql @view_sql;
SELECT N'Lecturer report ready on P7COPY; two rows per settlement (Earned and Spent), one ttid per row.' AS Result;
EXEC sys.sp_executesql N'
  SELECT TOP (50) settlement_id, session_name, library_user, volunteer,
         transaction_id, ttid, transaction_type, account_owner,
         credit_amount, operator_id, processed_at
  FROM dbo.VW_SESSION_CREDIT_REPORT
  ORDER BY settlement_id DESC, ttid DESC;
';
