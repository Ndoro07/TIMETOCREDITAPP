-- PHASE 8: CONVERT EARLIER PARTICIPANT_ID PRIMARY KEYS TO SEPARATE IDENTITY KEYS
-- P7COPY-ONLY TEST MIGRATION. NEVER RUN ON SAVAGEZA\SQLEXPRESS.
-- No DROP TABLE, no DELETE, no TRUNCATE. This script requires BOTH new tables
-- to be EMPTY and in their known older shape; otherwise it refuses to change them.
-- Keep the script as one SQL Server batch: no GO separators.
USE [TIMETOCREDITDB];
SET NOCOUNT ON;
SET XACT_ABORT ON;

IF UPPER(CONVERT(nvarchar(128), SERVERPROPERTY('ServerName'))) <> N'SAVAGEZA\P7COPY'
  THROW 51020, 'STOP: connect to SAVAGEZA\P7COPY, never the original SQL instance.', 1;

IF DB_NAME() <> N'TIMETOCREDITDB'
  THROW 51021, 'STOP: unexpected database.', 1;

IF NOT EXISTS (
  SELECT 1 FROM sys.extended_properties ep
  WHERE ep.class = 0 AND ep.name = N'TIMETOCREDITAPP_DISPOSABLE_COPY'
    AND CONVERT(nvarchar(128), ep.value) = N'desktop-session-writer-disposable-v1'
)
  THROW 51022, 'STOP: disposable test-copy marker is absent.', 1;

IF OBJECT_ID(N'dbo.Session_attendance',N'U') IS NULL
   OR OBJECT_ID(N'dbo.Session_credit_settlements',N'U') IS NULL
  THROW 51023, 'STOP: both earlier Phase 8 tables must already exist.', 1;

BEGIN TRY
  BEGIN TRANSACTION;

  DECLARE @lock_result int;
  EXEC @lock_result = sys.sp_getapplock
    @Resource=N'TIMETOCREDITAPP:admin-writes',
    @LockMode='Exclusive', @LockOwner='Transaction', @LockTimeout=10000;
  IF @lock_result < 0
    THROW 51024, 'STOP: could not acquire the exclusive application write lock.', 1;

  -- Acquire table locks before checking for data and hold them through conversion.
  IF EXISTS (SELECT 1 FROM dbo.Session_attendance WITH (TABLOCKX,HOLDLOCK))
     OR EXISTS (SELECT 1 FROM dbo.Session_credit_settlements WITH (TABLOCKX,HOLDLOCK))
    THROW 51025, 'STOP: attendance or settlements already contain data. Do NOT erase them; review a data-preserving migration.', 1;

  IF EXISTS (
    SELECT 1 FROM sys.columns
    WHERE object_id IN (OBJECT_ID(N'dbo.Session_attendance'), OBJECT_ID(N'dbo.Session_credit_settlements'))
      AND is_identity=1
  )
    THROW 51026, 'STOP: an IDENTITY key already exists. Do not convert again.', 1;

  IF COL_LENGTH('dbo.Session_attendance','attendance_id') IS NOT NULL
     OR COL_LENGTH('dbo.Session_credit_settlements','settlement_id') IS NOT NULL
     OR COL_LENGTH('dbo.Session_credit_settlements','attendance_id') IS NOT NULL
    THROW 51027, 'STOP: table columns are not in the expected earlier layout.', 1;

  -- Verify both known old primary keys and their key columns.
  IF NOT EXISTS (
    SELECT 1 FROM sys.indexes i
    JOIN sys.index_columns ic ON ic.object_id=i.object_id AND ic.index_id=i.index_id AND ic.key_ordinal=1
    JOIN sys.columns c ON c.object_id=ic.object_id AND c.column_id=ic.column_id
    WHERE i.object_id=OBJECT_ID(N'dbo.Session_attendance')
      AND i.name=N'PK_Session_attendance' AND i.is_primary_key=1
      AND c.name=N'participant_id'
  ) OR NOT EXISTS (
    SELECT 1 FROM sys.indexes i
    JOIN sys.index_columns ic ON ic.object_id=i.object_id AND ic.index_id=i.index_id AND ic.key_ordinal=1
    JOIN sys.columns c ON c.object_id=ic.object_id AND c.column_id=ic.column_id
    WHERE i.object_id=OBJECT_ID(N'dbo.Session_credit_settlements')
      AND i.name=N'PK_Session_credit_settlements' AND i.is_primary_key=1
      AND c.name=N'participant_id'
  )
    THROW 51028, 'STOP: expected participant_id primary key constraints are missing.', 1;

  -- Refuse unreviewed FK references to either new table.
  IF NOT EXISTS (
    SELECT 1 FROM sys.foreign_keys fk
    WHERE fk.name=N'FK_Session_settlements_participant'
      AND fk.parent_object_id=OBJECT_ID(N'dbo.Session_credit_settlements')
      AND fk.referenced_object_id=OBJECT_ID(N'dbo.Session_attendance')
  ) OR EXISTS (
    SELECT 1 FROM sys.foreign_keys fk
    WHERE fk.referenced_object_id IN (
      OBJECT_ID(N'dbo.Session_attendance'),
      OBJECT_ID(N'dbo.Session_credit_settlements')
    )
      AND fk.name<>N'FK_Session_settlements_participant'
  )
    THROW 51029, 'STOP: the old foreign-key dependencies differ from the reviewed model.', 1;

  IF EXISTS (
    SELECT 1 FROM sys.triggers
    WHERE parent_id IN (
      OBJECT_ID(N'dbo.Session_attendance'),
      OBJECT_ID(N'dbo.Session_credit_settlements')
    )
  )
    THROW 51030, 'STOP: unexpected table trigger requires review.', 1;

  -- These ALTER statements run in separately compiled dynamic batches after
  -- every safety guard passes, but remain inside the SAME SQL transaction.
  -- This avoids SQL Server compile-time column-resolution problems when
  -- a new column is added and then referenced later in the current batch.
  EXEC sys.sp_executesql N'ALTER TABLE dbo.Session_credit_settlements DROP CONSTRAINT FK_Session_settlements_participant;';
  EXEC sys.sp_executesql N'ALTER TABLE dbo.Session_credit_settlements DROP CONSTRAINT PK_Session_credit_settlements;';
  EXEC sys.sp_executesql N'ALTER TABLE dbo.Session_attendance DROP CONSTRAINT PK_Session_attendance;';

  EXEC sys.sp_executesql N'ALTER TABLE dbo.Session_attendance ADD attendance_id int IDENTITY(1,1) NOT NULL;';
  EXEC sys.sp_executesql N'ALTER TABLE dbo.Session_credit_settlements ADD settlement_id int IDENTITY(1,1) NOT NULL;';
  EXEC sys.sp_executesql N'ALTER TABLE dbo.Session_credit_settlements ADD attendance_id int NULL;';

  -- The older settlement participant_id column is retired ONLY because the
  -- script verifies that both tables contain zero records beforehand.
  EXEC sys.sp_executesql N'ALTER TABLE dbo.Session_credit_settlements DROP COLUMN participant_id;';
  EXEC sys.sp_executesql N'ALTER TABLE dbo.Session_credit_settlements ALTER COLUMN attendance_id int NOT NULL;';

  EXEC sys.sp_executesql N'ALTER TABLE dbo.Session_attendance
    ADD CONSTRAINT PK_Session_attendance PRIMARY KEY CLUSTERED(attendance_id);';
  EXEC sys.sp_executesql N'ALTER TABLE dbo.Session_attendance
    ADD CONSTRAINT UQ_Session_attendance_participant UNIQUE NONCLUSTERED(participant_id);';
  EXEC sys.sp_executesql N'ALTER TABLE dbo.Session_credit_settlements
    ADD CONSTRAINT PK_Session_credit_settlements PRIMARY KEY CLUSTERED(settlement_id);';
  EXEC sys.sp_executesql N'ALTER TABLE dbo.Session_credit_settlements
    ADD CONSTRAINT UQ_Session_settlements_attendance UNIQUE NONCLUSTERED(attendance_id);';
  EXEC sys.sp_executesql N'ALTER TABLE dbo.Session_credit_settlements
    ADD CONSTRAINT FK_Session_settlements_attendance
      FOREIGN KEY(attendance_id) REFERENCES dbo.Session_attendance(attendance_id);';

  COMMIT TRANSACTION;

  SELECT N'Conversion completed only on SAVAGEZA\P7COPY. Original database unchanged.' AS Result;

  SELECT t.name AS Table_Name,c.name AS Primary_Key,
    CASE WHEN c.is_identity=1 THEN 'YES' ELSE 'NO' END AS Auto_Generated
  FROM sys.tables t
  JOIN sys.indexes i ON i.object_id=t.object_id AND i.is_primary_key=1
  JOIN sys.index_columns ic ON ic.object_id=i.object_id
    AND ic.index_id=i.index_id AND ic.key_ordinal>0
  JOIN sys.columns c ON c.object_id=t.object_id AND c.column_id=ic.column_id
  WHERE t.name IN (N'Session_attendance',N'Session_credit_settlements')
  ORDER BY t.name;

END TRY
BEGIN CATCH
  IF @@TRANCOUNT>0 ROLLBACK TRANSACTION;
  THROW;
END CATCH;
