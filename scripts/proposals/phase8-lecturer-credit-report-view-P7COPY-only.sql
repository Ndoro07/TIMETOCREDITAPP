-- P7COPY-ONLY lecturer-friendly credit report.
-- A VIEW uses the existing Transactions table; it does not duplicate ledger data.
-- No INSERT, UPDATE, DELETE, or alterations of existing base tables.
USE [TIMETOCREDITDB];
SET NOCOUNT ON;
IF UPPER(CONVERT(nvarchar(128), SERVERPROPERTY('ServerName'))) <> N'SAVAGEZA\P7COPY'
  THROW 51100, 'STOP: This view script is restricted to SAVAGEZA\P7COPY.', 1;
IF DB_NAME() <> N'TIMETOCREDITDB'
  THROW 51101, 'STOP: Wrong database.', 1;
IF NOT EXISTS (
  SELECT 1 FROM sys.extended_properties
  WHERE class=0 AND name=N'TIMETOCREDITAPP_DISPOSABLE_COPY'
    AND CONVERT(nvarchar(128),value)=N'desktop-session-writer-disposable-v1'
)
  THROW 51102, 'STOP: Disposable test-copy marker missing.', 1;

-- CREATE OR ALTER VIEW is executed in its own dynamically compiled batch.
-- This keeps the P7COPY checks ahead of all schema operations (no GO).
DECLARE @view_sql nvarchar(max)=N'
CREATE OR ALTER VIEW dbo.VW_SESSION_CREDIT_REPORT
AS
SELECT
  sc.settlement_id AS Settlement_ID,
  os.session_title AS Session_Name,
  s.service_name AS Service_Name,
  l.library_name AS Library_Name,
  CONCAT(learner.first_name, CHAR(32), learner.last_name) AS Library_User,
  CONCAT(volunteer_person.first_name, CHAR(32), volunteer_person.last_name) AS Volunteer,
  sp.REQUEST_ID AS Request_ID,
  sc.attendance_id AS Attendance_ID,
  spent.transaction_id AS Spent_Transaction_ID,
  spent.ttid AS Spent_TTID,
  spent_type.type_name AS Spent_Transaction_Type,
  spent.credit_amount AS Credits_Spent,
  earned.transaction_id AS Earned_Transaction_ID,
  earned.ttid AS Earned_TTID,
  earned_type.type_name AS Earned_Transaction_Type,
  earned.credit_amount AS Credits_Earned,
  CONCAT(operator_person.first_name, CHAR(32), operator_person.last_name) AS Processed_By_Librarian,
  sc.processed_at_utc AS Processed_At
FROM dbo.Session_credit_settlements AS sc
JOIN dbo.Session_attendance AS sa ON sa.attendance_id=sc.attendance_id AND sa.attended=1
JOIN dbo.Session_participants AS sp ON sp.PARTICIPANT_ID=sa.participant_id
JOIN dbo.Online_sessions AS os ON os.session_id=sp.SESSION_ID
JOIN dbo.Service_requests AS req ON req.request_id=sp.REQUEST_ID
JOIN dbo.Services AS s ON s.service_id=req.service_id
JOIN dbo.Libraryusers_libraries AS ul ON ul.llid=sc.learner_llid AND ul.luid=req.luid
JOIN dbo.Library_users AS lu ON lu.luid=ul.luid
JOIN dbo.Persons AS learner ON learner.person_id=lu.person_id
JOIN dbo.Volunteers_libraries AS vl ON vl.vlid=sc.volunteer_vlid
  AND vl.vlid=s.vlid AND vl.library_id=ul.library_id
JOIN dbo.Volunteers AS v ON v.volunteer_id=vl.volunteer_id
JOIN dbo.Persons AS volunteer_person ON volunteer_person.person_id=v.person_id
JOIN dbo.Libraries AS l ON l.library_id=ul.library_id
JOIN dbo.Transactions AS spent ON spent.transaction_id=sc.spent_transaction_id
  AND spent.ttid=2 AND spent.request_id=req.request_id
  AND spent.credit_amount=sc.credit_amount
JOIN dbo.Transaction_types AS spent_type ON spent_type.ttid=spent.ttid
  AND spent_type.ttid=2 AND LOWER(LTRIM(RTRIM(spent_type.type_name)))=N''spent''
JOIN dbo.Transactions AS earned ON earned.transaction_id=sc.earned_transaction_id
  AND earned.ttid=1 AND earned.request_id=req.request_id
  AND earned.credit_amount=sc.credit_amount
JOIN dbo.Transaction_types AS earned_type ON earned_type.ttid=earned.ttid
  AND earned_type.ttid=1 AND LOWER(LTRIM(RTRIM(earned_type.type_name)))=N''earned''
JOIN dbo.Operators AS op ON op.operator_id=sc.operator_id
JOIN dbo.Persons AS operator_person ON operator_person.person_id=op.person_id;
';
EXEC sys.sp_executesql @view_sql;
SELECT N'Lecturer report view created on P7COPY. No table data was changed.' AS Result;
EXEC sys.sp_executesql N'SELECT TOP (20) * FROM dbo.VW_SESSION_CREDIT_REPORT ORDER BY Settlement_ID DESC;';
