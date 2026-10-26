// Generates review artifacts from the checked-in proposal. Never connects to SQL Server.
const fs=require('node:fs');
const path=require('node:path');
const {sqlArtifactText}=require('./sql-artifact-text');
const spec=require('../backend/database/contracts/session-mvp-v1.json');
const baseline=require('../backend/database/contracts/baseline-v1.json');
const q=(name)=>`[${name}]`;
const table=(name)=>`[dbo].${q(name)}`;
const addedTables=[...new Set(spec.columns.map(c=>c.table_name))].filter(t=>!baseline.columns.some(c=>c.table_name===t));
const oldTables=[...new Set(spec.columns.map(c=>c.table_name))].filter(t=>!addedTables.includes(t));
function type(c){return c.type_name+(['varchar','nvarchar'].includes(c.type_name)?`(${c.max_length/(c.type_name==='nvarchar'?2:1)})`:['datetime2','datetimeoffset'].includes(c.type_name)?`(${c.scale})`:'');}
function column(c){return `${q(c.column_name)} ${type(c)}${c.is_identity?' IDENTITY(1,1)':''} ${c.is_nullable?'NULL':'NOT NULL'}`;}
function groups(rows,key){return [...new Set(rows.map(r=>r[key]))].map(k=>rows.filter(r=>r[key]===k));}
const header=`-- PROPOSED Phase 7 session-MVP migration. NOT executed by app/npm test/start.\n-- Requires an explicitly approved disposable-copy rehearsal or separately approved deployment.\n-- Caller MUST begin a transaction, validate the exact before-stage with stages.detectStage,\n-- acquire the shared application lock, run this batch, validate the after-stage and commit.\n-- No GO, COMMIT, reference inserts, ownership backfill, account/ledger tables or balance updates.\nSET XACT_ABORT ON;\nSET ANSI_NULLS ON; SET QUOTED_IDENTIFIER ON; SET ANSI_PADDING ON;\nSET ANSI_WARNINGS ON; SET CONCAT_NULL_YIELDS_NULL ON; SET ARITHABORT ON; SET NUMERIC_ROUNDABORT OFF;\nIF DB_NAME() <> N'TIMETOCREDITDB' THROW 51000, 'Unexpected database.', 1;\nIF @@TRANCOUNT <> 1 THROW 51000, 'Caller-owned transaction required.', 1;\nIF CONVERT(nvarchar(128),SESSION_CONTEXT(N'P7_MIGRATION_APPROVAL')) <> N'session-mvp-v1-reviewed' OR SESSION_CONTEXT(N'P7_MIGRATION_APPROVAL') IS NULL\n THROW 51000, 'Explicit migration approval context required.', 1;\nIF ISNULL(APPLOCK_MODE(N'public',N'TIMETOCREDITAPP:admin-writes',N'Transaction'),N'NoLock') <> N'Exclusive'\n THROW 51000, 'Exclusive application lock required.', 1;\nIF CONVERT(int,SERVERPROPERTY('ProductMajorVersion')) < 13 OR (SELECT compatibility_level FROM sys.databases WHERE name=DB_NAME()) < 130\n THROW 51000, 'SQL Server 2016+ and compatibility 130+ required.', 1;\n`;
let up=header+`\n-- Exact baseline is checked by the caller; these are additional wrong-stage sentinels.\nIF OBJECT_ID(N'dbo.Request_session_agreements') IS NOT NULL OR COL_LENGTH(N'dbo.Online_sessions',N'request_id') IS NOT NULL\n THROW 51000, 'Expansion is not rerunnable; inspect metadata before retry.', 1;\n`;
for(const t of oldTables)up+=`ALTER TABLE ${table(t)} ADD ${spec.columns.filter(c=>c.table_name===t).map(column).join(', ')};\n`;
for(const t of addedTables)up+=`CREATE TABLE ${table(t)} (\n  ${spec.columns.filter(c=>c.table_name===t).map(column).join(',\n  ')}\n);\n`;
for(const rows of groups(spec.indexes,'index_name')){const x=rows[0],cols=rows.map(r=>q(r.column_name)).join(', ');up+=x.is_primary_key?`ALTER TABLE ${table(x.table_name)} ADD CONSTRAINT ${q(x.index_name)} PRIMARY KEY CLUSTERED (${cols});\n`:`CREATE ${x.is_unique?'UNIQUE ':''}NONCLUSTERED INDEX ${q(x.index_name)} ON ${table(x.table_name)} (${cols})${x.has_filter?' WHERE '+x.filter_definition:''};\n`;}
for(const rows of groups(spec.foreignKeys,'constraint_name')){const f=rows[0];up+=`ALTER TABLE ${table(f.source_table)} WITH CHECK ADD CONSTRAINT ${q(f.constraint_name)} FOREIGN KEY (${rows.map(r=>q(r.source_column)).join(', ')}) REFERENCES ${table(f.target_table)} (${rows.map(r=>q(r.target_column)).join(', ')}) ON DELETE NO ACTION ON UPDATE NO ACTION;\n`;}
for(const c of spec.checks)up+=`ALTER TABLE ${table(c.table_name)} WITH CHECK ADD CONSTRAINT ${q(c.constraint_name)} CHECK (${c.definition});\n`;
for(const t of addedTables)up+=`DENY INSERT, UPDATE, DELETE ON OBJECT::${table(t)} TO [public];\n`;
up+='-- Caller must validate complete session-mvp-v1 metadata before committing.\n';
let down=header+`\n-- Exact session-mvp-v1 is checked by the caller before this batch.\n-- Abort on ANY managed data or revocation; do not clear it to force rollback.\n`;
for(const t of addedTables)down+=`IF EXISTS (SELECT 1 FROM ${table(t)} WITH (UPDLOCK,HOLDLOCK)) THROW 51000, 'Phase 7 evidence exists: retain schema and forward-fix.', 1;\n`;
for(const t of oldTables)down+=`IF EXISTS (SELECT 1 FROM ${table(t)} WITH (UPDLOCK,HOLDLOCK) WHERE ${spec.columns.filter(c=>c.table_name===t).map(c=>q(c.column_name)+' IS NOT NULL').join(' OR ')}) THROW 51000, 'Phase 7 context or revocation exists: down is unsafe.', 1;\n`;
for(const rows of groups(spec.foreignKeys,'constraint_name').reverse())down+=`ALTER TABLE ${table(rows[0].source_table)} DROP CONSTRAINT ${q(rows[0].constraint_name)};\n`;
for(const c of spec.checks)down+=`ALTER TABLE ${table(c.table_name)} DROP CONSTRAINT ${q(c.constraint_name)};\n`;
for(const rows of groups(spec.indexes,'index_name').reverse()){const x=rows[0];if(!x.is_primary_key)down+=`DROP INDEX ${q(x.index_name)} ON ${table(x.table_name)};\n`;}
for(const t of [...addedTables].reverse())down+=`DROP TABLE ${table(t)};\n`;
for(const t of oldTables)down+=`ALTER TABLE ${table(t)} DROP COLUMN ${spec.columns.filter(c=>c.table_name===t).map(c=>q(c.column_name)).join(', ')};\n`;
down+='-- Caller must validate complete baseline-v1 metadata before committing.\n';
function artifacts(){return {'001-up.sql':up,'001-down-empty-only.sql':down};}
if(require.main===module){
 const check=process.argv.includes('--check');
 for(const[name,content]of Object.entries(artifacts())){
  const file=path.join(__dirname,'../migrations/phase7-session-mvp',name);
  if(check){if(sqlArtifactText(fs.readFileSync(file,'utf8'))!==content)throw new Error('Migration artifact drift: '+name);}else fs.writeFileSync(file,content);
 }
 console.log(check?'Migration artifacts match the reviewed proposal.':'SQL review artifacts generated locally. No SQL connection or execution.');
}
module.exports={artifacts};
