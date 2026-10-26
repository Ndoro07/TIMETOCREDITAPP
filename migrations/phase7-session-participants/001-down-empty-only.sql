-- BLOCKED SYNTHETIC SKETCH: fresh source metadata (including backup) is required.
-- REVIEW ONLY: desktop-participants-v1 to participants-session-writer-proposal-v1.
-- Caller: exact full metadata check before/after, SERIALIZABLE transaction, exclusive common app lock.
-- Never execute on SAVAGEZA\SQLEXPRESS. No implicit commit, backfill or reference initialization.
SET XACT_ABORT ON;
THROW 51000,'Not deployable: no reviewed participant metadata contract is available.',1;
SET ANSI_NULLS ON; SET QUOTED_IDENTIFIER ON; SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON; SET CONCAT_NULL_YIELDS_NULL ON; SET ARITHABORT ON; SET NUMERIC_ROUNDABORT OFF;
IF DB_NAME()<>N'TIMETOCREDITDB' OR @@TRANCOUNT<>1 THROW 51000,'Wrong database or missing caller transaction.',1;
IF ISNULL(CONVERT(nvarchar(128),SERVERPROPERTY('ServerName')),N'') IN (N'SAVAGEZA\SQLEXPRESS',N'LAPTOP-PK6NTIG6\SQLEXPRESS') THROW 51000,'Known live server refused.',1;
IF ISNULL(CONVERT(nvarchar(128),SESSION_CONTEXT(N'P7_MIGRATION_APPROVAL')),N'')<>N'participants-session-writer-proposal-v1-reviewed' THROW 51000,'Separate explicit DDL approval required.',1;
IF ISNULL(APPLOCK_MODE(N'public',N'TIMETOCREDITAPP:admin-writes',N'Transaction'),N'NoLock')<>N'Exclusive' THROW 51000,'Exclusive common application lock required.',1;
IF EXISTS(SELECT 1 FROM [dbo].[Session_schedules] WITH (UPDLOCK,HOLDLOCK)) THROW 51000,'Managed evidence exists: disable and forward-fix; no destructive downgrade.',1;
IF EXISTS(SELECT 1 FROM [dbo].[Session_request_bindings] WITH (UPDLOCK,HOLDLOCK)) THROW 51000,'Managed evidence exists: disable and forward-fix; no destructive downgrade.',1;
-- Retain legacy-table DENYs. Restore only separately reviewed pre-migration permission snapshots.
ALTER TABLE [dbo].[Session_request_bindings] DROP CONSTRAINT [FK_P7W_release_actor];
ALTER TABLE [dbo].[Session_request_bindings] DROP CONSTRAINT [FK_P7W_scope];
ALTER TABLE [dbo].[Session_request_bindings] DROP CONSTRAINT [FK_P7W_member];
ALTER TABLE [dbo].[Session_request_bindings] DROP CONSTRAINT [FK_P7W_request];
ALTER TABLE [dbo].[Session_request_bindings] DROP CONSTRAINT [FK_P7W_participant];
ALTER TABLE [dbo].[Session_schedules] DROP CONSTRAINT [FK_P7W_creator];
ALTER TABLE [dbo].[Session_schedules] DROP CONSTRAINT [FK_P7W_library];
ALTER TABLE [dbo].[Session_schedules] DROP CONSTRAINT [FK_P7W_owner];
ALTER TABLE [dbo].[Session_schedules] DROP CONSTRAINT [FK_P7W_session];
DROP TABLE [dbo].[Session_request_bindings];
DROP TABLE [dbo].[Session_schedules];
DROP INDEX [UX_P7W_member] ON [dbo].[Libraryusers_libraries];
DROP INDEX [UX_P7W_request] ON [dbo].[Service_requests];
DROP INDEX [UX_P7W_participant] ON [dbo].[Session_participants];
DROP INDEX [UX_P7W_owner_library] ON [dbo].[Volunteers_libraries];
DROP INDEX [UX_P7W_service_owner] ON [dbo].[Services];
