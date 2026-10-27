-- Phase 8: safely rename settlement processed_by_operator_id -> operator_id
-- ONLY on the verified disposable SAVAGEZA\P7COPY / TIMETOCREDITDB.
-- This is a column rename, NOT a table rebuild. Existing rows and FK
-- references to Operators.operator_id are preserved.
-- Stop the local app before executing so no writer is active.
USE [TIMETOCREDITDB];
SET NOCOUNT ON;
SET XACT_ABORT ON;

IF UPPER(CONVERT(nvarchar(128),SERVERPROPERTY('ServerName'))) <> N'SAVAGEZA\P7COPY'
  THROW 51200,'STOP: Only the isolated SAVAGEZA\P7COPY test instance is allowed.',1;
IF DB_NAME() <> N'TIMETOCREDITDB'
  THROW 51201,'STOP: Wrong database selected.',1;
IF NOT EXISTS (
  SELECT 1 FROM sys.extended_properties ep
  WHERE ep.class=0 AND ep.name=N'TIMETOCREDITAPP_DISPOSABLE_COPY'
    AND CONVERT(nvarchar(128),ep.value)=N'desktop-session-writer-disposable-v1'
)
  THROW 51202,'STOP: Disposable test-copy marker missing.',1;
IF OBJECT_ID(N'dbo.Session_credit_settlements',N'U') IS NULL
  THROW 51203,'STOP: Settlement table is missing.',1;

BEGIN TRY
  BEGIN TRANSACTION;
  DECLARE @lock_result int;
  EXEC @lock_result=sys.sp_getapplock
    @Resource=N'TIMETOCREDITAPP:admin-writes',
    @LockMode='Exclusive',
    @LockOwner='Transaction',
    @LockTimeout=10000;
  IF @lock_result<0
    THROW 51204,'STOP: Could not obtain the application write lock.',1;

  IF COL_LENGTH(N'dbo.Session_credit_settlements',N'processed_by_operator_id') IS NULL
     OR COL_LENGTH(N'dbo.Session_credit_settlements',N'operator_id') IS NOT NULL
    THROW 51205,'STOP: The column is already renamed or the table differs from the reviewed shape.',1;

  IF NOT EXISTS (
    SELECT 1 FROM sys.foreign_keys fk
    JOIN sys.foreign_key_columns fkc ON fkc.constraint_object_id=fk.object_id
    JOIN sys.columns source ON source.object_id=fkc.parent_object_id
      AND source.column_id=fkc.parent_column_id
    JOIN sys.columns target ON target.object_id=fkc.referenced_object_id
      AND target.column_id=fkc.referenced_column_id
    WHERE fk.name=N'FK_Session_settlements_operator'
      AND fk.parent_object_id=OBJECT_ID(N'dbo.Session_credit_settlements')
      AND fk.referenced_object_id=OBJECT_ID(N'dbo.Operators')
      AND source.name=N'processed_by_operator_id'
      AND target.name=N'operator_id'
      AND fk.is_disabled=0 AND fk.is_not_trusted=0
  )
    THROW 51206,'STOP: The reviewed Librarian foreign key was not found.',1;

  IF EXISTS (
    SELECT 1 FROM sys.sql_expression_dependencies d
    WHERE d.referenced_id=OBJECT_ID(N'dbo.Session_credit_settlements')
      AND d.referenced_minor_id=COLUMNPROPERTY(OBJECT_ID(N'dbo.Session_credit_settlements'),N'processed_by_operator_id',N'ColumnId')
      AND d.referencing_id<>OBJECT_ID(N'dbo.Session_credit_settlements')
  )
    THROW 51207,'STOP: A persisted dependent SQL object references the old column. Review it before renaming.',1;

  EXEC sys.sp_rename
    @objname=N'dbo.Session_credit_settlements.processed_by_operator_id',
    @newname=N'operator_id',
    @objtype=N'COLUMN';

  IF COL_LENGTH(N'dbo.Session_credit_settlements',N'operator_id') IS NULL
     OR COL_LENGTH(N'dbo.Session_credit_settlements',N'processed_by_operator_id') IS NOT NULL
    THROW 51208,'STOP: Rename verification failed.',1;
  IF NOT EXISTS (
    SELECT 1 FROM sys.foreign_keys fk
    JOIN sys.foreign_key_columns fkc ON fkc.constraint_object_id=fk.object_id
    JOIN sys.columns source ON source.object_id=fkc.parent_object_id
      AND source.column_id=fkc.parent_column_id
    JOIN sys.columns target ON target.object_id=fkc.referenced_object_id
      AND target.column_id=fkc.referenced_column_id
    WHERE fk.name=N'FK_Session_settlements_operator'
      AND fk.parent_object_id=OBJECT_ID(N'dbo.Session_credit_settlements')
      AND fk.referenced_object_id=OBJECT_ID(N'dbo.Operators')
      AND source.name=N'operator_id' AND target.name=N'operator_id'
      AND fk.is_disabled=0 AND fk.is_not_trusted=0
  )
    THROW 51209,'STOP: Renamed foreign key did not verify.',1;

  COMMIT TRANSACTION;

  SELECT N'Settlement Librarian FK renamed safely to operator_id on P7COPY.' AS Result;
  SELECT fk.name AS Foreign_Key_Name,source.name AS Column_Name,
    target.name AS References_Column
  FROM sys.foreign_keys fk
  JOIN sys.foreign_key_columns fkc ON fkc.constraint_object_id=fk.object_id
  JOIN sys.columns source ON source.object_id=fkc.parent_object_id AND source.column_id=fkc.parent_column_id
  JOIN sys.columns target ON target.object_id=fkc.referenced_object_id AND target.column_id=fkc.referenced_column_id
  WHERE fk.name=N'FK_Session_settlements_operator'
    AND fk.parent_object_id=OBJECT_ID(N'dbo.Session_credit_settlements');
END TRY
BEGIN CATCH
  IF @@TRANCOUNT>0 ROLLBACK TRANSACTION;
  THROW;
END CATCH;
