-- PROPOSED Phase 7 session-MVP migration. NOT executed by app/npm test/start.
-- Requires an explicitly approved disposable-copy rehearsal or separately approved deployment.
-- Caller MUST begin a transaction, validate the exact before-stage with stages.detectStage,
-- acquire the shared application lock, run this batch, validate the after-stage and commit.
-- No GO, COMMIT, reference inserts, ownership backfill, account/ledger tables or balance updates.
SET XACT_ABORT ON;
SET ANSI_NULLS ON; SET QUOTED_IDENTIFIER ON; SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON; SET CONCAT_NULL_YIELDS_NULL ON; SET ARITHABORT ON; SET NUMERIC_ROUNDABORT OFF;
IF DB_NAME() <> N'TIMETOCREDITDB' THROW 51000, 'Unexpected database.', 1;
IF @@TRANCOUNT <> 1 THROW 51000, 'Caller-owned transaction required.', 1;
IF CONVERT(nvarchar(128),SESSION_CONTEXT(N'P7_MIGRATION_APPROVAL')) <> N'session-mvp-v1-reviewed' OR SESSION_CONTEXT(N'P7_MIGRATION_APPROVAL') IS NULL
 THROW 51000, 'Explicit migration approval context required.', 1;
IF ISNULL(APPLOCK_MODE(N'public',N'TIMETOCREDITAPP:admin-writes',N'Transaction'),N'NoLock') <> N'Exclusive'
 THROW 51000, 'Exclusive application lock required.', 1;
IF CONVERT(int,SERVERPROPERTY('ProductMajorVersion')) < 13 OR (SELECT compatibility_level FROM sys.databases WHERE name=DB_NAME()) < 130
 THROW 51000, 'SQL Server 2016+ and compatibility 130+ required.', 1;

-- Exact baseline is checked by the caller; these are additional wrong-stage sentinels.
IF OBJECT_ID(N'dbo.Request_session_agreements') IS NOT NULL OR COL_LENGTH(N'dbo.Online_sessions',N'request_id') IS NOT NULL
 THROW 51000, 'Expansion is not rerunnable; inspect metadata before retry.', 1;
ALTER TABLE [dbo].[Libraryusers_libraries] ADD [revoked_at_utc] datetime2(3) NULL, [revoked_by_person_id] int NULL, [revocation_reason] nvarchar(500) NULL;
ALTER TABLE [dbo].[Volunteers_libraries] ADD [revoked_at_utc] datetime2(3) NULL, [revoked_by_person_id] int NULL, [revocation_reason] nvarchar(500) NULL;
ALTER TABLE [dbo].[Service_requests] ADD [phase7_version] tinyint NULL, [created_at_utc] datetime2(3) NULL;
ALTER TABLE [dbo].[Online_sessions] ADD [request_id] int NULL, [revision] int NULL, [phase7_version] tinyint NULL, [starts_at] datetimeoffset(0) NULL, [ends_at] datetimeoffset(0) NULL, [host_started_at_utc] datetime2(3) NULL, [host_ended_at_utc] datetime2(3) NULL;
CREATE TABLE [dbo].[Request_session_agreements] (
  [request_id] int NOT NULL,
  [service_id] int NOT NULL,
  [library_id] int NOT NULL,
  [requester_llid] int NOT NULL,
  [volunteer_vlid] int NOT NULL,
  [credit_amount] int NOT NULL,
  [quoted_by_person_id] int NOT NULL,
  [revision] int NOT NULL,
  [phase7_version] tinyint NOT NULL,
  [terms_snapshot] nvarchar(1000) NOT NULL,
  [policy_version] smallint NOT NULL,
  [quoted_at_utc] datetime2(3) NOT NULL,
  [accepted_at_utc] datetime2(3) NULL,
  [accepted_by_person_id] int NULL
);
CREATE TABLE [dbo].[Session_participations] (
  [participation_id] int IDENTITY(1,1) NOT NULL,
  [session_id] int NOT NULL,
  [llid] int NULL,
  [vlid] int NULL,
  [added_at_utc] datetime2(3) NOT NULL
);
CREATE TABLE [dbo].[Session_events] (
  [event_id] int IDENTITY(1,1) NOT NULL,
  [session_id] int NOT NULL,
  [actor_person_id] int NOT NULL,
  [session_revision] int NOT NULL,
  [participation_id] int NULL,
  [reference_event_id] int NULL,
  [event_code] varchar(32) NOT NULL,
  [actor_role_at_event] varchar(30) NOT NULL,
  [recorded_at_utc] datetime2(3) NOT NULL,
  [observed_start_at_utc] datetime2(3) NULL,
  [observed_end_at_utc] datetime2(3) NULL,
  [evidence_source] varchar(24) NOT NULL,
  [evidence_reference] nvarchar(200) NULL,
  [reason] nvarchar(500) NULL
);
CREATE UNIQUE NONCLUSTERED INDEX [UX_P7_Libraryusers_libraries_library] ON [dbo].[Libraryusers_libraries] ([llid], [library_id]);
CREATE UNIQUE NONCLUSTERED INDEX [UX_P7_Volunteers_libraries_library] ON [dbo].[Volunteers_libraries] ([vlid], [library_id]);
CREATE UNIQUE NONCLUSTERED INDEX [UX_P7_requests_version] ON [dbo].[Service_requests] ([request_id], [phase7_version]);
CREATE UNIQUE NONCLUSTERED INDEX [UX_P7_requests_service] ON [dbo].[Service_requests] ([request_id], [service_id]);
CREATE UNIQUE NONCLUSTERED INDEX [UX_P7_services_owner] ON [dbo].[Services] ([service_id], [vlid]);
ALTER TABLE [dbo].[Request_session_agreements] ADD CONSTRAINT [PK_P7_agreements] PRIMARY KEY CLUSTERED ([request_id]);
CREATE NONCLUSTERED INDEX [IX_P7_session_request] ON [dbo].[Online_sessions] ([request_id], [starts_at], [session_id]) WHERE [request_id] IS NOT NULL;
ALTER TABLE [dbo].[Session_participations] ADD CONSTRAINT [PK_P7_participations] PRIMARY KEY CLUSTERED ([participation_id]);
CREATE UNIQUE NONCLUSTERED INDEX [UX_P7_participation_user] ON [dbo].[Session_participations] ([session_id], [llid]) WHERE [llid] IS NOT NULL;
CREATE UNIQUE NONCLUSTERED INDEX [UX_P7_participation_volunteer] ON [dbo].[Session_participations] ([session_id], [vlid]) WHERE [vlid] IS NOT NULL;
CREATE NONCLUSTERED INDEX [IX_P7_participation_session] ON [dbo].[Session_participations] ([session_id], [participation_id]);
ALTER TABLE [dbo].[Session_events] ADD CONSTRAINT [PK_P7_events] PRIMARY KEY CLUSTERED ([event_id]);
CREATE NONCLUSTERED INDEX [IX_P7_event_session] ON [dbo].[Session_events] ([session_id], [event_id]);
CREATE NONCLUSTERED INDEX [IX_P7_event_participation] ON [dbo].[Session_events] ([participation_id], [event_id]);
ALTER TABLE [dbo].[Libraryusers_libraries] WITH CHECK ADD CONSTRAINT [FK_P7_Libraryusers_libraries_revoker] FOREIGN KEY ([revoked_by_person_id]) REFERENCES [dbo].[Persons] ([person_id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[Volunteers_libraries] WITH CHECK ADD CONSTRAINT [FK_P7_Volunteers_libraries_revoker] FOREIGN KEY ([revoked_by_person_id]) REFERENCES [dbo].[Persons] ([person_id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[Request_session_agreements] WITH CHECK ADD CONSTRAINT [FK_P7_agreement_request] FOREIGN KEY ([request_id]) REFERENCES [dbo].[Service_requests] ([request_id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[Request_session_agreements] WITH CHECK ADD CONSTRAINT [FK_P7_agreement_version] FOREIGN KEY ([request_id], [phase7_version]) REFERENCES [dbo].[Service_requests] ([request_id], [phase7_version]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[Request_session_agreements] WITH CHECK ADD CONSTRAINT [FK_P7_agreement_service] FOREIGN KEY ([request_id], [service_id]) REFERENCES [dbo].[Service_requests] ([request_id], [service_id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[Request_session_agreements] WITH CHECK ADD CONSTRAINT [FK_P7_agreement_owner] FOREIGN KEY ([service_id], [volunteer_vlid]) REFERENCES [dbo].[Services] ([service_id], [vlid]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[Request_session_agreements] WITH CHECK ADD CONSTRAINT [FK_P7_agreement_library] FOREIGN KEY ([library_id]) REFERENCES [dbo].[Libraries] ([library_id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[Request_session_agreements] WITH CHECK ADD CONSTRAINT [FK_P7_agreement_requester] FOREIGN KEY ([requester_llid], [library_id]) REFERENCES [dbo].[Libraryusers_libraries] ([llid], [library_id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[Request_session_agreements] WITH CHECK ADD CONSTRAINT [FK_P7_agreement_volunteer] FOREIGN KEY ([volunteer_vlid], [library_id]) REFERENCES [dbo].[Volunteers_libraries] ([vlid], [library_id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[Request_session_agreements] WITH CHECK ADD CONSTRAINT [FK_P7_agreement_quoted_by_person_id] FOREIGN KEY ([quoted_by_person_id]) REFERENCES [dbo].[Persons] ([person_id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[Request_session_agreements] WITH CHECK ADD CONSTRAINT [FK_P7_agreement_accepted_by_person_id] FOREIGN KEY ([accepted_by_person_id]) REFERENCES [dbo].[Persons] ([person_id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[Online_sessions] WITH CHECK ADD CONSTRAINT [FK_P7_session_request] FOREIGN KEY ([request_id]) REFERENCES [dbo].[Service_requests] ([request_id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[Online_sessions] WITH CHECK ADD CONSTRAINT [FK_P7_session_agreement] FOREIGN KEY ([request_id]) REFERENCES [dbo].[Request_session_agreements] ([request_id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[Session_participations] WITH CHECK ADD CONSTRAINT [FK_P7_participation_session] FOREIGN KEY ([session_id]) REFERENCES [dbo].[Online_sessions] ([session_id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[Session_participations] WITH CHECK ADD CONSTRAINT [FK_P7_participation_user] FOREIGN KEY ([llid]) REFERENCES [dbo].[Libraryusers_libraries] ([llid]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[Session_participations] WITH CHECK ADD CONSTRAINT [FK_P7_participation_volunteer] FOREIGN KEY ([vlid]) REFERENCES [dbo].[Volunteers_libraries] ([vlid]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[Session_events] WITH CHECK ADD CONSTRAINT [FK_P7_event_session] FOREIGN KEY ([session_id]) REFERENCES [dbo].[Online_sessions] ([session_id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[Session_events] WITH CHECK ADD CONSTRAINT [FK_P7_event_participation] FOREIGN KEY ([participation_id]) REFERENCES [dbo].[Session_participations] ([participation_id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[Session_events] WITH CHECK ADD CONSTRAINT [FK_P7_event_actor] FOREIGN KEY ([actor_person_id]) REFERENCES [dbo].[Persons] ([person_id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[Session_events] WITH CHECK ADD CONSTRAINT [FK_P7_event_reference] FOREIGN KEY ([reference_event_id]) REFERENCES [dbo].[Session_events] ([event_id]) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE [dbo].[Libraryusers_libraries] WITH CHECK ADD CONSTRAINT [CK_P7_Libraryusers_libraries_revocation] CHECK (([revoked_at_utc] IS NULL AND [revoked_by_person_id] IS NULL AND [revocation_reason] IS NULL) OR ([revoked_at_utc] IS NOT NULL AND [revoked_by_person_id] IS NOT NULL AND [revocation_reason] IS NOT NULL AND LEN(LTRIM(RTRIM([revocation_reason]))) > 0));
ALTER TABLE [dbo].[Volunteers_libraries] WITH CHECK ADD CONSTRAINT [CK_P7_Volunteers_libraries_revocation] CHECK (([revoked_at_utc] IS NULL AND [revoked_by_person_id] IS NULL AND [revocation_reason] IS NULL) OR ([revoked_at_utc] IS NOT NULL AND [revoked_by_person_id] IS NOT NULL AND [revocation_reason] IS NOT NULL AND LEN(LTRIM(RTRIM([revocation_reason]))) > 0));
ALTER TABLE [dbo].[Service_requests] WITH CHECK ADD CONSTRAINT [CK_P7_requests_provenance] CHECK (([phase7_version] IS NULL AND [created_at_utc] IS NULL) OR ([phase7_version] IS NOT NULL AND [phase7_version] = 1 AND [created_at_utc] IS NOT NULL));
ALTER TABLE [dbo].[Request_session_agreements] WITH CHECK ADD CONSTRAINT [CK_P7_agreement_terms] CHECK ([phase7_version] = 1 AND [credit_amount] > 0 AND [policy_version] > 0 AND [revision] > 0 AND LEN(LTRIM(RTRIM([terms_snapshot]))) > 0);
ALTER TABLE [dbo].[Request_session_agreements] WITH CHECK ADD CONSTRAINT [CK_P7_agreement_acceptance] CHECK (([accepted_at_utc] IS NULL AND [accepted_by_person_id] IS NULL) OR ([accepted_at_utc] IS NOT NULL AND [accepted_by_person_id] IS NOT NULL AND [accepted_at_utc] >= [quoted_at_utc]));
ALTER TABLE [dbo].[Online_sessions] WITH CHECK ADD CONSTRAINT [CK_P7_session_context] CHECK (([request_id] IS NULL AND [revision] IS NULL AND [phase7_version] IS NULL AND [starts_at] IS NULL AND [ends_at] IS NULL AND [host_started_at_utc] IS NULL AND [host_ended_at_utc] IS NULL) OR ([request_id] IS NOT NULL AND [revision] IS NOT NULL AND [phase7_version] IS NOT NULL AND [starts_at] IS NOT NULL AND [ends_at] IS NOT NULL AND [session_title] IS NOT NULL AND [platform] IS NOT NULL AND [join_link] IS NOT NULL AND [status_id] IS NOT NULL AND [phase7_version] = 1 AND [revision] > 0 AND [ends_at] > [starts_at] AND LEN(LTRIM(RTRIM([session_title]))) > 0 AND LEN(LTRIM(RTRIM([platform]))) > 0 AND LEN(LTRIM(RTRIM([join_link]))) > 0 AND ([host_ended_at_utc] IS NULL OR ([host_started_at_utc] IS NOT NULL AND [host_ended_at_utc] > [host_started_at_utc]))));
ALTER TABLE [dbo].[Session_participations] WITH CHECK ADD CONSTRAINT [CK_P7_participation_party] CHECK (([llid] IS NOT NULL AND [vlid] IS NULL) OR ([llid] IS NULL AND [vlid] IS NOT NULL));
ALTER TABLE [dbo].[Session_events] WITH CHECK ADD CONSTRAINT [CK_P7_event_interval] CHECK (([observed_start_at_utc] IS NULL AND [observed_end_at_utc] IS NULL) OR ([observed_start_at_utc] IS NOT NULL AND [observed_end_at_utc] IS NOT NULL AND [observed_end_at_utc] > [observed_start_at_utc]));
ALTER TABLE [dbo].[Session_events] WITH CHECK ADD CONSTRAINT [CK_P7_event_code] CHECK ([event_code] IN ('SCHEDULE_CREATED','SCHEDULE_CHANGED','HOST_STARTED','HOST_ENDED','SESSION_CANCELLED','LINK_RELEASED','ATTENDANCE_CLAIMED','ATTENDANCE_CORROBORATED','ATTENDANCE_VERIFIED','ATTENDANCE_REJECTED','ATTENDANCE_DISPUTED','SESSION_COMPLETED') AND [evidence_source] IN ('APPLICATION_ACTION','MANUAL_ATTESTATION','MANUAL_REVIEW') AND [actor_role_at_event] IN ('Volunteer','Library User','Operator') AND [session_revision] > 0);
ALTER TABLE [dbo].[Session_events] WITH CHECK ADD CONSTRAINT [CK_P7_event_reason] CHECK ([event_code] IN ('SCHEDULE_CREATED','HOST_STARTED','HOST_ENDED','LINK_RELEASED','ATTENDANCE_CLAIMED','ATTENDANCE_CORROBORATED','ATTENDANCE_VERIFIED','SESSION_COMPLETED') OR ([reason] IS NOT NULL AND LEN(LTRIM(RTRIM([reason]))) > 0));
DENY INSERT, UPDATE, DELETE ON OBJECT::[dbo].[Request_session_agreements] TO [public];
DENY INSERT, UPDATE, DELETE ON OBJECT::[dbo].[Session_participations] TO [public];
DENY INSERT, UPDATE, DELETE ON OBJECT::[dbo].[Session_events] TO [public];
-- Caller must validate complete session-mvp-v1 metadata before committing.
