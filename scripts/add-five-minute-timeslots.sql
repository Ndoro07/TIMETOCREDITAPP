-- Optional, manual one-time setup of five-minute session dropdown choices (08:00 to 22:00).
-- Target: user's ORIGINAL SQL Server instance SAVAGEZA\SQLEXPRESS only.
-- Existing Timeslots, session rows, request links and IDs are preserved.
-- NO script is executed automatically by Node, npm, git or application startup.
USE [TIMETOCREDITDB];
GO
SET NOCOUNT ON;
SET XACT_ABORT ON;

IF UPPER(CONVERT(nvarchar(128),SERVERPROPERTY('ServerName'))) <> N'SAVAGEZA\SQLEXPRESS'
   OR DB_NAME() <> N'TIMETOCREDITDB'
BEGIN
    THROW 51000, 'STOP: Connect to SAVAGEZA\SQLEXPRESS / TIMETOCREDITDB before running.', 1;
END;

IF OBJECT_ID(N'dbo.Timeslots',N'U') IS NULL
   OR COL_LENGTH(N'dbo.Timeslots',N'slot_id') IS NULL
   OR COL_LENGTH(N'dbo.Timeslots',N'timeslot') IS NULL
BEGIN
    THROW 51001, 'STOP: The expected Timeslots table or columns are missing.', 1;
END;

BEGIN TRY
    BEGIN TRANSACTION;

    ;WITH ticks AS (
        SELECT 0 AS n
        UNION ALL SELECT n + 1 FROM ticks WHERE n < 168
    ),
    choices AS (
        SELECT CONCAT(
            RIGHT('0' + CONVERT(varchar(2), 8 + n / 12), 2),
            ':',
            RIGHT('0' + CONVERT(varchar(2), (n % 12) * 5), 2)
        ) AS timeslot
        FROM ticks
    )
    INSERT INTO dbo.Timeslots(timeslot)
    SELECT c.timeslot
    FROM choices AS c
    WHERE NOT EXISTS (
        SELECT 1 FROM dbo.Timeslots AS existing WITH (UPDLOCK,HOLDLOCK)
        WHERE LTRIM(RTRIM(existing.timeslot))=c.timeslot
    )
    OPTION (MAXRECURSION 200);

    DECLARE @inserted int = @@ROWCOUNT;
    COMMIT TRANSACTION;

    SELECT @inserted AS new_five_minute_timeslots_added;
    SELECT slot_id,timeslot
    FROM dbo.Timeslots
    WHERE TRY_CONVERT(time(0),timeslot) >= '08:00:00'
      AND TRY_CONVERT(time(0),timeslot) <= '22:00:00'
    ORDER BY TRY_CONVERT(time(0),timeslot),slot_id;
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
