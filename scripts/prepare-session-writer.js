// Offline review generation only. No connection, migration or production stage registration.
const fs=require('node:fs'),path=require('node:path');
const {source,contract}=require('../backend/sessions/proposed-contract');
const {sqlArtifactText}=require('./sql-artifact-text');
const q=n=>`[${n}]`,t=n=>`[dbo].${q(n)}`;
const groups=(rows,key)=>[...new Set(rows.map(r=>r[key]))].map(k=>rows.filter(r=>r[key]===k));
const tables=['Session_schedules','Session_request_bindings'];
const indexes=contract.indexes.filter(x=>!source.indexes.some(s=>s.index_name===x.index_name));
const fks=contract.foreignKeys.filter(x=>!source.foreignKeys.some(s=>s.constraint_name===x.constraint_name));
const header=`-- BLOCKED SYNTHETIC SKETCH: fresh source metadata (including backup) is required.
-- REVIEW ONLY: desktop-participants-v1 to participants-session-writer-proposal-v1.
-- Caller: exact full metadata check before/after, SERIALIZABLE transaction, exclusive common app lock.
-- Never execute on SAVAGEZA\\SQLEXPRESS. No implicit commit, backfill or reference initialization.
SET XACT_ABORT ON;
THROW 51000,'Not deployable: no reviewed participant metadata contract is available.',1;
SET ANSI_NULLS ON; SET QUOTED_IDENTIFIER ON; SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON; SET CONCAT_NULL_YIELDS_NULL ON; SET ARITHABORT ON; SET NUMERIC_ROUNDABORT OFF;
IF DB_NAME()<>N'TIMETOCREDITDB' OR @@TRANCOUNT<>1 THROW 51000,'Wrong database or missing caller transaction.',1;
IF ISNULL(CONVERT(nvarchar(128),SERVERPROPERTY('ServerName')),N'') IN (N'SAVAGEZA\\SQLEXPRESS',N'LAPTOP-PK6NTIG6\\SQLEXPRESS') THROW 51000,'Known live server refused.',1;
IF ISNULL(CONVERT(nvarchar(128),SESSION_CONTEXT(N'P7_MIGRATION_APPROVAL')),N'')<>N'participants-session-writer-proposal-v1-reviewed' THROW 51000,'Separate explicit DDL approval required.',1;
IF ISNULL(APPLOCK_MODE(N'public',N'TIMETOCREDITAPP:admin-writes',N'Transaction'),N'NoLock')<>N'Exclusive' THROW 51000,'Exclusive common application lock required.',1;
`;
function artifacts(){
 let up=header;
 for(const table of tables){
  up+=`IF OBJECT_ID(N'dbo.${table}') IS NOT NULL THROW 51000,'Expansion already exists: inspect before retry.',1;\n`;
  up+=`CREATE TABLE ${t(table)} (\n${contract.columns.filter(c=>c.table_name===table).map(c=>` ${q(c.column_name)} ${c.type_name}${c.type_name==='varchar'?`(${c.max_length}) COLLATE ${c.collation_name}`:c.type_name==='binary'?`(${c.max_length})`:['datetime2','datetimeoffset'].includes(c.type_name)?`(${c.scale})`:''} ${c.is_nullable?'NULL':'NOT NULL'}`).join(',\n')}\n);\n`;
 }
 for(const rows of groups(indexes,'index_name')){const x=rows[0],cols=rows.map(r=>q(r.column_name)).join(',');up+=x.is_primary_key?`ALTER TABLE ${t(x.table_name)} ADD CONSTRAINT ${q(x.index_name)} PRIMARY KEY CLUSTERED (${cols});\n`:`CREATE UNIQUE NONCLUSTERED INDEX ${q(x.index_name)} ON ${t(x.table_name)} (${cols})${x.has_filter?' WHERE '+x.filter_definition:''};\n`;}
 for(const rows of groups(fks,'constraint_name')){const x=rows[0];up+=`ALTER TABLE ${t(x.source_table)} WITH CHECK ADD CONSTRAINT ${q(x.constraint_name)} FOREIGN KEY (${rows.map(r=>q(r.source_column)).join(',')}) REFERENCES ${t(x.target_table)} (${rows.map(r=>q(r.target_column)).join(',')}) ON DELETE NO ACTION ON UPDATE NO ACTION;\n`;}
 for(const c of contract.checks)up+=`ALTER TABLE ${t(c.table_name)} WITH CHECK ADD CONSTRAINT ${q(c.constraint_name)} CHECK (${c.definition});\n`;
 // Application identities cannot run the proposed JS writer with direct DML privileges.
 for(const table of [...tables,'Online_sessions','Session_participants'])up+=`DENY INSERT,UPDATE,DELETE ON OBJECT::${t(table)} TO [public];\n`;
 let down=header;
 for(const table of tables)down+=`IF EXISTS(SELECT 1 FROM ${t(table)} WITH (UPDLOCK,HOLDLOCK)) THROW 51000,'Managed evidence exists: disable and forward-fix; no destructive downgrade.',1;\n`;
 // DENYs on legacy tables are intentionally retained: SQL has no safe way to infer preexisting grants.
 down+='-- Retain legacy-table DENYs. Restore only separately reviewed pre-migration permission snapshots.\n';
 for(const rows of groups(fks,'constraint_name').reverse())down+=`ALTER TABLE ${t(rows[0].source_table)} DROP CONSTRAINT ${q(rows[0].constraint_name)};\n`;
 for(const table of [...tables].reverse())down+=`DROP TABLE ${t(table)};\n`;
 for(const rows of groups(indexes.filter(x=>!tables.includes(x.table_name)),'index_name').reverse())down+=`DROP INDEX ${q(rows[0].index_name)} ON ${t(rows[0].table_name)};\n`;
 return {'001-up.sql':up,'001-down-empty-only.sql':down,'target-contract.json':JSON.stringify(contract,null,2)+'\n'};
}
if(require.main===module)for(const [name,value]of Object.entries(artifacts())){
 const file=path.join(__dirname,'../migrations/phase7-session-participants',name);
 if(process.argv.includes('--check')){if(sqlArtifactText(fs.readFileSync(file,'utf8'))!==value)throw Error('Review artifact drift: '+name);}
 else fs.writeFileSync(file,value);
}
module.exports={artifacts};
