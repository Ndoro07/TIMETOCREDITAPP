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
IF OBJECT_ID(N'dbo.Session_schedules') IS NOT NULL THROW 51000,'Expansion already exists: inspect before retry.',1;
CREATE TABLE [dbo].[Session_schedules] (
 [session_id] int NOT NULL,
 [service_id] int NOT NULL,
 [vlid] int NOT NULL,
 [library_id] int NOT NULL,
 [created_by_person_id] int NOT NULL,
 [operation_key] uniqueidentifier NOT NULL,
 [payload_hash] binary(32) NOT NULL,
 [starts_at] datetimeoffset(0) NOT NULL,
 [ends_at] datetimeoffset(0) NOT NULL,
 [lifecycle] varchar(20) COLLATE SQL_Latin1_General_CP1_CI_AS NOT NULL,
 [created_at_utc] datetime2(3) NOT NULL
);
IF OBJECT_ID(N'dbo.Session_request_bindings') IS NOT NULL THROW 51000,'Expansion already exists: inspect before retry.',1;
CREATE TABLE [dbo].[Session_request_bindings] (
 [participant_id] int NOT NULL,
 [session_id] int NOT NULL,
 [request_id] int NOT NULL,
 [service_id] int NOT NULL,
 [luid] int NOT NULL,
 [llid] int NOT NULL,
 [library_id] int NOT NULL,
 [released_at_utc] datetime2(3) NULL,
 [released_by_person_id] int NULL,
 [release_reason] varchar(300) COLLATE SQL_Latin1_General_CP1_CI_AS NULL
);
ALTER TABLE [dbo].[Session_schedules] ADD CONSTRAINT [PK_P7W_schedules] PRIMARY KEY CLUSTERED ([session_id]);
ALTER TABLE [dbo].[Session_request_bindings] ADD CONSTRAINT [PK_P7W_bindings] PRIMARY KEY CLUSTERED ([participant_id]);
CREATE UNIQUE NONCLUSTERED INDEX [UX_P7W_operation] ON [dbo].[Session_schedules] ([operation_key]);
CREATE UNIQUE NONCLUSTERED INDEX [UX_P7W_scope] ON [dbo].[Session_schedules] ([session_id],[service_id],[library_id]);
CREATE UNIQUE NONCLUSTERED INDEX [UX_P7W_session_request] ON [dbo].[Session_request_bindings] ([session_id],[request_id]);
CREATE UNIQUE NONCLUSTERED INDEX [UX_P7W_active_request] ON [dbo].[Session_request_bindings] ([request_id]) WHERE [released_at_utc] IS NULL;
CREATE UNIQUE NONCLUSTERED INDEX [UX_P7W_service_owner] ON [dbo].[Services] ([service_id],[vlid]);
CREATE UNIQUE NONCLUSTERED INDEX [UX_P7W_owner_library] ON [dbo].[Volunteers_libraries] ([vlid],[library_id]);
CREATE UNIQUE NONCLUSTERED INDEX [UX_P7W_participant] ON [dbo].[Session_participants] ([PARTICIPANT_ID],[SESSION_ID],[REQUEST_ID]);
CREATE UNIQUE NONCLUSTERED INDEX [UX_P7W_request] ON [dbo].[Service_requests] ([request_id],[service_id],[luid]);
CREATE UNIQUE NONCLUSTERED INDEX [UX_P7W_member] ON [dbo].[Libraryusers_libraries] ([llid],[luid],[library_id]);
ALTER TABLE [dbo].[Session_schedules] WITH CHECK ADD CONSTRAINT [FK_P7W_session] FOREIGN KEY ([session_id]) REFERENCES [dbo].[Online_sessions] ([session_id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[Session_schedules] WITH CHECK ADD CONSTRAINT [FK_P7W_owner] FOREIGN KEY ([service_id],[vlid]) REFERENCES [dbo].[Services] ([service_id],[vlid]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[Session_schedules] WITH CHECK ADD CONSTRAINT [FK_P7W_library] FOREIGN KEY ([vlid],[library_id]) REFERENCES [dbo].[Volunteers_libraries] ([vlid],[library_id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[Session_schedules] WITH CHECK ADD CONSTRAINT [FK_P7W_creator] FOREIGN KEY ([created_by_person_id]) REFERENCES [dbo].[Persons] ([person_id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[Session_request_bindings] WITH CHECK ADD CONSTRAINT [FK_P7W_participant] FOREIGN KEY ([participant_id],[session_id],[request_id]) REFERENCES [dbo].[Session_participants] ([PARTICIPANT_ID],[SESSION_ID],[REQUEST_ID]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[Session_request_bindings] WITH CHECK ADD CONSTRAINT [FK_P7W_request] FOREIGN KEY ([request_id],[service_id],[luid]) REFERENCES [dbo].[Service_requests] ([request_id],[service_id],[luid]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[Session_request_bindings] WITH CHECK ADD CONSTRAINT [FK_P7W_member] FOREIGN KEY ([llid],[luid],[library_id]) REFERENCES [dbo].[Libraryusers_libraries] ([llid],[luid],[library_id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[Session_request_bindings] WITH CHECK ADD CONSTRAINT [FK_P7W_scope] FOREIGN KEY ([session_id],[service_id],[library_id]) REFERENCES [dbo].[Session_schedules] ([session_id],[service_id],[library_id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[Session_request_bindings] WITH CHECK ADD CONSTRAINT [FK_P7W_release_actor] FOREIGN KEY ([released_by_person_id]) REFERENCES [dbo].[Persons] ([person_id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[Session_schedules] WITH CHECK ADD CONSTRAINT [CK_P7W_interval] CHECK ([ends_at]>[starts_at] AND DATEPART(TZOFFSET,[starts_at])=120 AND DATEPART(TZOFFSET,[ends_at])=120 AND CONVERT(date,[starts_at])=CONVERT(date,[ends_at]) AND CONVERT(time,[starts_at])>='10:00' AND CONVERT(time,[ends_at])<='18:00');
ALTER TABLE [dbo].[Session_schedules] WITH CHECK ADD CONSTRAINT [CK_P7W_lifecycle] CHECK ([lifecycle] IN ('Scheduled','Live','Completed','Cancelled'));
ALTER TABLE [dbo].[Session_request_bindings] WITH CHECK ADD CONSTRAINT [CK_P7W_release] CHECK (([released_at_utc] IS NULL AND [released_by_person_id] IS NULL AND [release_reason] IS NULL) OR ([released_at_utc] IS NOT NULL AND [released_by_person_id] IS NOT NULL AND [release_reason] IS NOT NULL AND LEN(LTRIM(RTRIM([release_reason])))>0));
DENY INSERT,UPDATE,DELETE ON OBJECT::[dbo].[Session_schedules] TO [public];
DENY INSERT,UPDATE,DELETE ON OBJECT::[dbo].[Session_request_bindings] TO [public];
DENY INSERT,UPDATE,DELETE ON OBJECT::[dbo].[Online_sessions] TO [public];
DENY INSERT,UPDATE,DELETE ON OBJECT::[dbo].[Session_participants] TO [public];
