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

-- Exact session-mvp-v1 is checked by the caller before this batch.
-- Abort on ANY managed data or revocation; do not clear it to force rollback.
IF EXISTS (SELECT 1 FROM [dbo].[Request_session_agreements] WITH (UPDLOCK,HOLDLOCK)) THROW 51000, 'Phase 7 evidence exists: retain schema and forward-fix.', 1;
IF EXISTS (SELECT 1 FROM [dbo].[Session_participations] WITH (UPDLOCK,HOLDLOCK)) THROW 51000, 'Phase 7 evidence exists: retain schema and forward-fix.', 1;
IF EXISTS (SELECT 1 FROM [dbo].[Session_events] WITH (UPDLOCK,HOLDLOCK)) THROW 51000, 'Phase 7 evidence exists: retain schema and forward-fix.', 1;
IF EXISTS (SELECT 1 FROM [dbo].[Libraryusers_libraries] WITH (UPDLOCK,HOLDLOCK) WHERE [revoked_at_utc] IS NOT NULL OR [revoked_by_person_id] IS NOT NULL OR [revocation_reason] IS NOT NULL) THROW 51000, 'Phase 7 context or revocation exists: down is unsafe.', 1;
IF EXISTS (SELECT 1 FROM [dbo].[Volunteers_libraries] WITH (UPDLOCK,HOLDLOCK) WHERE [revoked_at_utc] IS NOT NULL OR [revoked_by_person_id] IS NOT NULL OR [revocation_reason] IS NOT NULL) THROW 51000, 'Phase 7 context or revocation exists: down is unsafe.', 1;
IF EXISTS (SELECT 1 FROM [dbo].[Service_requests] WITH (UPDLOCK,HOLDLOCK) WHERE [phase7_version] IS NOT NULL OR [created_at_utc] IS NOT NULL) THROW 51000, 'Phase 7 context or revocation exists: down is unsafe.', 1;
IF EXISTS (SELECT 1 FROM [dbo].[Online_sessions] WITH (UPDLOCK,HOLDLOCK) WHERE [request_id] IS NOT NULL OR [revision] IS NOT NULL OR [phase7_version] IS NOT NULL OR [starts_at] IS NOT NULL OR [ends_at] IS NOT NULL OR [host_started_at_utc] IS NOT NULL OR [host_ended_at_utc] IS NOT NULL) THROW 51000, 'Phase 7 context or revocation exists: down is unsafe.', 1;
ALTER TABLE [dbo].[Session_events] DROP CONSTRAINT [FK_P7_event_reference];
ALTER TABLE [dbo].[Session_events] DROP CONSTRAINT [FK_P7_event_actor];
ALTER TABLE [dbo].[Session_events] DROP CONSTRAINT [FK_P7_event_participation];
ALTER TABLE [dbo].[Session_events] DROP CONSTRAINT [FK_P7_event_session];
ALTER TABLE [dbo].[Session_participations] DROP CONSTRAINT [FK_P7_participation_volunteer];
ALTER TABLE [dbo].[Session_participations] DROP CONSTRAINT [FK_P7_participation_user];
ALTER TABLE [dbo].[Session_participations] DROP CONSTRAINT [FK_P7_participation_session];
ALTER TABLE [dbo].[Online_sessions] DROP CONSTRAINT [FK_P7_session_agreement];
ALTER TABLE [dbo].[Online_sessions] DROP CONSTRAINT [FK_P7_session_request];
ALTER TABLE [dbo].[Request_session_agreements] DROP CONSTRAINT [FK_P7_agreement_accepted_by_person_id];
ALTER TABLE [dbo].[Request_session_agreements] DROP CONSTRAINT [FK_P7_agreement_quoted_by_person_id];
ALTER TABLE [dbo].[Request_session_agreements] DROP CONSTRAINT [FK_P7_agreement_volunteer];
ALTER TABLE [dbo].[Request_session_agreements] DROP CONSTRAINT [FK_P7_agreement_requester];
ALTER TABLE [dbo].[Request_session_agreements] DROP CONSTRAINT [FK_P7_agreement_library];
ALTER TABLE [dbo].[Request_session_agreements] DROP CONSTRAINT [FK_P7_agreement_owner];
ALTER TABLE [dbo].[Request_session_agreements] DROP CONSTRAINT [FK_P7_agreement_service];
ALTER TABLE [dbo].[Request_session_agreements] DROP CONSTRAINT [FK_P7_agreement_version];
ALTER TABLE [dbo].[Request_session_agreements] DROP CONSTRAINT [FK_P7_agreement_request];
ALTER TABLE [dbo].[Volunteers_libraries] DROP CONSTRAINT [FK_P7_Volunteers_libraries_revoker];
ALTER TABLE [dbo].[Libraryusers_libraries] DROP CONSTRAINT [FK_P7_Libraryusers_libraries_revoker];
ALTER TABLE [dbo].[Libraryusers_libraries] DROP CONSTRAINT [CK_P7_Libraryusers_libraries_revocation];
ALTER TABLE [dbo].[Volunteers_libraries] DROP CONSTRAINT [CK_P7_Volunteers_libraries_revocation];
ALTER TABLE [dbo].[Service_requests] DROP CONSTRAINT [CK_P7_requests_provenance];
ALTER TABLE [dbo].[Request_session_agreements] DROP CONSTRAINT [CK_P7_agreement_terms];
ALTER TABLE [dbo].[Request_session_agreements] DROP CONSTRAINT [CK_P7_agreement_acceptance];
ALTER TABLE [dbo].[Online_sessions] DROP CONSTRAINT [CK_P7_session_context];
ALTER TABLE [dbo].[Session_participations] DROP CONSTRAINT [CK_P7_participation_party];
ALTER TABLE [dbo].[Session_events] DROP CONSTRAINT [CK_P7_event_interval];
ALTER TABLE [dbo].[Session_events] DROP CONSTRAINT [CK_P7_event_code];
ALTER TABLE [dbo].[Session_events] DROP CONSTRAINT [CK_P7_event_reason];
DROP INDEX [IX_P7_event_participation] ON [dbo].[Session_events];
DROP INDEX [IX_P7_event_session] ON [dbo].[Session_events];
DROP INDEX [IX_P7_participation_session] ON [dbo].[Session_participations];
DROP INDEX [UX_P7_participation_volunteer] ON [dbo].[Session_participations];
DROP INDEX [UX_P7_participation_user] ON [dbo].[Session_participations];
DROP INDEX [IX_P7_session_request] ON [dbo].[Online_sessions];
DROP INDEX [UX_P7_services_owner] ON [dbo].[Services];
DROP INDEX [UX_P7_requests_service] ON [dbo].[Service_requests];
DROP INDEX [UX_P7_requests_version] ON [dbo].[Service_requests];
DROP INDEX [UX_P7_Volunteers_libraries_library] ON [dbo].[Volunteers_libraries];
DROP INDEX [UX_P7_Libraryusers_libraries_library] ON [dbo].[Libraryusers_libraries];
DROP TABLE [dbo].[Session_events];
DROP TABLE [dbo].[Session_participations];
DROP TABLE [dbo].[Request_session_agreements];
ALTER TABLE [dbo].[Libraryusers_libraries] DROP COLUMN [revoked_at_utc], [revoked_by_person_id], [revocation_reason];
ALTER TABLE [dbo].[Volunteers_libraries] DROP COLUMN [revoked_at_utc], [revoked_by_person_id], [revocation_reason];
ALTER TABLE [dbo].[Service_requests] DROP COLUMN [phase7_version], [created_at_utc];
ALTER TABLE [dbo].[Online_sessions] DROP COLUMN [request_id], [revision], [phase7_version], [starts_at], [ends_at], [host_started_at_utc], [host_ended_at_utc];
-- Caller must validate complete baseline-v1 metadata before committing.
