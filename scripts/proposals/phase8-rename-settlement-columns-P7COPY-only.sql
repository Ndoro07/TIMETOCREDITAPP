-- P7COPY-ONLY Phase 8 column renaming. This alters NO financial data.
-- Existing 1-to-1 settlement/attendance and two Transactions foreign keys are retained.
-- Supports either an already-renamed operator_id or the original processed_by_operator_id.
-- Stop the P7COPY Node.js app BEFORE executing. Do not run on SQLEXPRESS.
-- The two transaction IDs are deliberately NOT collapsed into ttid;
-- ttid identifies Earned/Spent TYPES, not transaction records.
USE [TIMETOCREDITDB];
SET NOCOUNT ON;
SET XACT_ABORT ON;

IF UPPER(CONVERT(nvarchar(128),SERVERPROPERTY('ServerName')))<>N'SAVAGEZA\P7COPY'
  THROW 51300,'STOP: This migration is restricted to SAVAGEZA\P7COPY.',1;
IF DB_NAME()<>N'TIMETOCREDITDB'
  THROW 51301,'STOP: Wrong database selected.',1;
IF NOT EXISTS(
  SELECT 1 FROM sys.extended_properties
  WHERE class=0 AND name=N'TIMETOCREDITAPP_DISPOSABLE_COPY'
    AND CONVERT(nvarchar(128),value)=N'desktop-session-writer-disposable-v1'
)
  THROW 51302,'STOP: Disposable test-copy marker missing.',1;
IF OBJECT_ID(N'dbo.Session_credit_settlements',N'U') IS NULL
  THROW 51303,'STOP: Settlement table missing.',1;

BEGIN TRY
  BEGIN TRANSACTION;
  DECLARE @lock_result int;
  EXEC @lock_result=sys.sp_getapplock
    @Resource=N'TIMETOCREDITAPP:admin-writes',
    @LockMode='Exclusive',
    @LockOwner='Transaction',
    @LockTimeout=10000;
  IF @lock_result<0
    THROW 51304,'STOP: Could not lock application writes.',1;

  DECLARE @names TABLE(
    old_column sysname NOT NULL,
    new_column sysname NOT NULL,
    fk_name sysname NULL,
    target_table sysname NULL,
    target_column sysname NULL
  );
  INSERT @names(old_column,new_column,fk_name,target_table,target_column)
  VALUES
    (N'processed_by_operator_id',N'operator_id',
      N'FK_Session_settlements_operator',N'Operators',N'operator_id'),
    (N'learner_llid',N'llid',
      N'FK_Session_settlements_learner',N'Libraryusers_libraries',N'llid'),
    (N'volunteer_vlid',N'vlid',
      N'FK_Session_settlements_volunteer',N'Volunteers_libraries',N'vlid'),
    (N'processed_at_utc',N'processed_at',NULL,NULL,NULL);

  -- Each field must exist with exactly ONE old/new name.
  IF EXISTS(
    SELECT 1 FROM @names n
    WHERE (
      CASE WHEN COL_LENGTH(N'dbo.Session_credit_settlements',n.old_column) IS NOT NULL THEN 1 ELSE 0 END
      +CASE WHEN COL_LENGTH(N'dbo.Session_credit_settlements',n.new_column) IS NOT NULL THEN 1 ELSE 0 END
    )<>1
  )
    THROW 51305,'STOP: Unexpected old/new column combination. No renames committed.',1;

  -- The foreign keys MUST still reference their genuine membership/operator tables.
  IF EXISTS(
    SELECT 1 FROM @names n WHERE n.fk_name IS NOT NULL AND NOT EXISTS(
      SELECT 1 FROM sys.foreign_keys fk
      JOIN sys.foreign_key_columns fkc ON fkc.constraint_object_id=fk.object_id
      JOIN sys.columns source_col ON source_col.object_id=fkc.parent_object_id
        AND source_col.column_id=fkc.parent_column_id
      JOIN sys.columns target_col ON target_col.object_id=fkc.referenced_object_id
        AND target_col.column_id=fkc.referenced_column_id
      WHERE fk.name=n.fk_name
        AND fk.parent_object_id=OBJECT_ID(N'dbo.Session_credit_settlements')
        AND fk.referenced_object_id=OBJECT_ID(N'dbo.'+n.target_table)
        AND source_col.name=CASE
          WHEN COL_LENGTH(N'dbo.Session_credit_settlements',n.old_column) IS NOT NULL
            THEN n.old_column ELSE n.new_column END
        AND target_col.name=n.target_column
        AND fk.is_disabled=0 AND fk.is_not_trusted=0
    )
  )
    THROW 51306,'STOP: Unexpected settlement FK; data and schema preserved.',1;

  -- Verify both separate transaction record links remain unique and trusted.
  IF NOT EXISTS(
    SELECT 1 FROM sys.foreign_keys fk
    JOIN sys.foreign_key_columns fkc ON fkc.constraint_object_id=fk.object_id
    JOIN sys.columns c ON c.object_id=fkc.parent_object_id
      AND c.column_id=fkc.parent_column_id
    WHERE fk.name=N'FK_Session_settlements_spent'
      AND fk.parent_object_id=OBJECT_ID(N'dbo.Session_credit_settlements')
      AND fk.referenced_object_id=OBJECT_ID(N'dbo.Transactions')
      AND c.name=N'spent_transaction_id'
      AND fk.is_disabled=0 AND fk.is_not_trusted=0
  ) OR NOT EXISTS(
    SELECT 1 FROM sys.foreign_keys fk
    JOIN sys.foreign_key_columns fkc ON fkc.constraint_object_id=fk.object_id
    JOIN sys.columns c ON c.object_id=fkc.parent_object_id
      AND c.column_id=fkc.parent_column_id
    WHERE fk.name=N'FK_Session_settlements_earned'
      AND fk.parent_object_id=OBJECT_ID(N'dbo.Session_credit_settlements')
      AND fk.referenced_object_id=OBJECT_ID(N'dbo.Transactions')
      AND c.name=N'earned_transaction_id'
      AND fk.is_disabled=0 AND fk.is_not_trusted=0
  )
    THROW 51307,'STOP: Expected transaction FKs missing.',1;

  DECLARE @rename_count int=(
    SELECT COUNT(*) FROM @names n
    WHERE COL_LENGTH(N'dbo.Session_credit_settlements',n.old_column) IS NOT NULL
  );

  -- Non-schema-bound views can cache old column names; never silently break one.
  IF @rename_count>0 AND OBJECT_ID(N'dbo.VW_SESSION_CREDIT_REPORT',N'V') IS NOT NULL
    THROW 51308,'STOP: Existing lecturer report depends on old names. Review/replace that view before any column rename.',1;

  -- Stop conservatively if ANY persisted view/function/module depends on the
  -- settlement table; SQL Server can omit column IDs for non-schema-bound views.
  IF @rename_count>0 AND EXISTS(
    SELECT 1 FROM sys.sql_expression_dependencies d
    WHERE d.referenced_id=OBJECT_ID(N'dbo.Session_credit_settlements')
      AND d.referencing_id<>d.referenced_id
  )
    THROW 51309,'STOP: Another SQL module references settlements. Review its definitions before renaming.',1;

  IF COL_LENGTH(N'dbo.Session_credit_settlements',N'processed_by_operator_id') IS NOT NULL
    EXEC sys.sp_rename
      @objname=N'dbo.Session_credit_settlements.processed_by_operator_id',
      @newname=N'operator_id',@objtype=N'COLUMN';

  IF COL_LENGTH(N'dbo.Session_credit_settlements',N'learner_llid') IS NOT NULL
    EXEC sys.sp_rename
      @objname=N'dbo.Session_credit_settlements.learner_llid',
      @newname=N'llid',@objtype=N'COLUMN';

  IF COL_LENGTH(N'dbo.Session_credit_settlements',N'volunteer_vlid') IS NOT NULL
    EXEC sys.sp_rename
      @objname=N'dbo.Session_credit_settlements.volunteer_vlid',
      @newname=N'vlid',@objtype=N'COLUMN';

  IF COL_LENGTH(N'dbo.Session_credit_settlements',N'processed_at_utc') IS NOT NULL
    EXEC sys.sp_rename
      @objname=N'dbo.Session_credit_settlements.processed_at_utc',
      @newname=N'processed_at',@objtype=N'COLUMN';

  -- Verify exact new names and original FK targets before committing.
  IF EXISTS(
    SELECT 1 FROM @names n
    WHERE COL_LENGTH(N'dbo.Session_credit_settlements',n.old_column) IS NOT NULL
       OR COL_LENGTH(N'dbo.Session_credit_settlements',n.new_column) IS NULL
  )
    THROW 51310,'STOP: Rename result inconsistent; rolling back.',1;

  IF EXISTS(
    SELECT 1 FROM @names n WHERE n.fk_name IS NOT NULL AND NOT EXISTS(
      SELECT 1 FROM sys.foreign_keys fk
      JOIN sys.foreign_key_columns fkc ON fkc.constraint_object_id=fk.object_id
      JOIN sys.columns source_col ON source_col.object_id=fkc.parent_object_id
        AND source_col.column_id=fkc.parent_column_id
      JOIN sys.columns target_col ON target_col.object_id=fkc.referenced_object_id
        AND target_col.column_id=fkc.referenced_column_id
      WHERE fk.name=n.fk_name
        AND fk.parent_object_id=OBJECT_ID(N'dbo.Session_credit_settlements')
        AND fk.referenced_object_id=OBJECT_ID(N'dbo.'+n.target_table)
        AND source_col.name=n.new_column AND target_col.name=n.target_column
        AND fk.is_disabled=0 AND fk.is_not_trusted=0
    )
  )
    THROW 51311,'STOP: FK verification failed after rename; rolling back.',1;

  COMMIT TRANSACTION;

  SELECT @rename_count AS Columns_Renamed,
    N'P7COPY settlement columns now use operator_id, llid, vlid and processed_at.' AS Result;
  SELECT c.name AS Column_Name
  FROM sys.columns c
  WHERE c.object_id=OBJECT_ID(N'dbo.Session_credit_settlements')
  ORDER BY c.column_id;
END TRY
BEGIN CATCH
  IF @@TRANCOUNT>0 ROLLBACK TRANSACTION;
  THROW;
END CATCH;
