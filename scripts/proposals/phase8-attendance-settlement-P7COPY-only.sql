-- PHASE 8: ADDITIVE ATTENDANCE + IDEMPOTENT SETTLEMENT TABLES
-- Independent IDENTITY primary keys; UNIQUE foreign keys prevent duplicate attendance/settlement.
-- DRAFT. DO NOT RUN WITHOUT EXPLICIT USER APPROVAL.
-- This script is intentionally restricted to disposable SAVAGEZA\P7COPY.
-- It does NOT touch the live SAVAGEZA\SQLEXPRESS instance.
-- Run only after reviewing the updated exact metadata contract.
USE [TIMETOCREDITDB];
SET NOCOUNT ON;
SET XACT_ABORT ON;

IF UPPER(CONVERT(nvarchar(128),SERVERPROPERTY('ServerName'))) <> N'SAVAGEZA\P7COPY'
BEGIN
  THROW 51000,'STOP: this migration is restricted to disposable SAVAGEZA\P7COPY.',1;
END;
IF DB_ID(N'TIMETOCREDITDB') IS NULL
BEGIN
  THROW 51001,'STOP: TIMETOCREDITDB does not exist on disposable P7COPY.',1;
END;
IF NOT EXISTS (
  SELECT 1 FROM sys.extended_properties ep
  WHERE ep.class=0 AND ep.name=N'TIMETOCREDITAPP_DISPOSABLE_COPY'
    AND CONVERT(nvarchar(128),ep.value)=N'desktop-session-writer-disposable-v1'
)
BEGIN
  THROW 51002,'STOP: reviewed disposable-copy marker is missing.',1;
END;
IF OBJECT_ID(N'dbo.Session_attendance',N'U') IS NOT NULL OR
   OBJECT_ID(N'dbo.Session_credit_settlements',N'U') IS NOT NULL
BEGIN
  THROW 51003,'STOP: attendance tables already exist; do not replay this migration.',1;
END;

BEGIN TRY
  BEGIN TRANSACTION;

  -- P7COPY may predate the Earned/Spent lookup rows added on the original.
  -- This insert is ONLY inside the independently guarded disposable-copy transaction.
  IF NOT EXISTS (SELECT 1 FROM dbo.Transaction_types WITH (UPDLOCK,HOLDLOCK) WHERE type_name=N'Earned')
    INSERT dbo.Transaction_types(type_name) VALUES(N'Earned');
  IF NOT EXISTS (SELECT 1 FROM dbo.Transaction_types WITH (UPDLOCK,HOLDLOCK) WHERE type_name=N'Spent')
    INSERT dbo.Transaction_types(type_name) VALUES(N'Spent');
  IF (SELECT COUNT(*) FROM dbo.Transaction_types WHERE LOWER(LTRIM(RTRIM(type_name))) IN(N'earned',N'spent') OR ttid IN (1,2))<>2
    OR NOT EXISTS(SELECT 1 FROM dbo.Transaction_types WHERE ttid=1 AND LOWER(LTRIM(RTRIM(type_name)))=N'earned')
    OR NOT EXISTS(SELECT 1 FROM dbo.Transaction_types WHERE ttid=2 AND LOWER(LTRIM(RTRIM(type_name)))=N'spent')
    THROW 51004,'STOP: Earned/Spent transaction IDs do not match 1/2. No schema changes were saved.',1;

  CREATE TABLE dbo.Session_attendance (
    attendance_id int IDENTITY(1,1) NOT NULL,
    participant_id int NOT NULL,
    attended bit NOT NULL,
    confirmed_by_operator_id int NOT NULL,
    confirmed_at_utc datetime2(0) NOT NULL,
    CONSTRAINT PK_Session_attendance PRIMARY KEY CLUSTERED(attendance_id),
    CONSTRAINT UQ_Session_attendance_participant UNIQUE NONCLUSTERED(participant_id),
    CONSTRAINT FK_Session_attendance_participant
      FOREIGN KEY(participant_id) REFERENCES dbo.Session_participants(PARTICIPANT_ID),
    CONSTRAINT FK_Session_attendance_operator
      FOREIGN KEY(confirmed_by_operator_id) REFERENCES dbo.Operators(operator_id)
  );

  CREATE TABLE dbo.Session_credit_settlements (
    settlement_id int IDENTITY(1,1) NOT NULL,
    attendance_id int NOT NULL,
    spent_transaction_id int NOT NULL,
    earned_transaction_id int NOT NULL,
    learner_llid int NOT NULL,
    volunteer_vlid int NOT NULL,
    credit_amount int NOT NULL,
    processed_by_operator_id int NOT NULL,
    processed_at_utc datetime2(0) NOT NULL,
    CONSTRAINT PK_Session_credit_settlements PRIMARY KEY CLUSTERED(settlement_id),
    CONSTRAINT UQ_Session_settlements_attendance UNIQUE NONCLUSTERED(attendance_id),
    CONSTRAINT UQ_Session_settlements_spent UNIQUE NONCLUSTERED(spent_transaction_id),
    CONSTRAINT UQ_Session_settlements_earned UNIQUE NONCLUSTERED(earned_transaction_id),
    CONSTRAINT FK_Session_settlements_attendance
      FOREIGN KEY(attendance_id) REFERENCES dbo.Session_attendance(attendance_id),
    CONSTRAINT FK_Session_settlements_spent
      FOREIGN KEY(spent_transaction_id) REFERENCES dbo.Transactions(transaction_id),
    CONSTRAINT FK_Session_settlements_earned
      FOREIGN KEY(earned_transaction_id) REFERENCES dbo.Transactions(transaction_id),
    CONSTRAINT FK_Session_settlements_learner
      FOREIGN KEY(learner_llid) REFERENCES dbo.Libraryusers_libraries(llid),
    CONSTRAINT FK_Session_settlements_volunteer
      FOREIGN KEY(volunteer_vlid) REFERENCES dbo.Volunteers_libraries(vlid),
    CONSTRAINT FK_Session_settlements_operator
      FOREIGN KEY(processed_by_operator_id) REFERENCES dbo.Operators(operator_id)
  );

  COMMIT TRANSACTION;
  SELECT 'Phase 8 attendance/settlement schema installed on disposable P7COPY only.' AS result;
END TRY
BEGIN CATCH
  IF @@TRANCOUNT>0 ROLLBACK TRANSACTION;
  THROW;
END CATCH;
