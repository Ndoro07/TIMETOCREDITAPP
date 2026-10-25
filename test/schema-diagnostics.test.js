const {test}=require('node:test');
const assert=require('node:assert/strict');
const {diagnoseSchema}=require('../backend/database/schema-diagnostics');
const {detectStage}=require('../backend/database/stages');
const {stageReport}=require('../fixtures/schema-stages');
const {main}=require('../scripts/check-db-stage');
for(const stage of ['baseline-v1','session-mvp-v1'])test('diagnostics accept only the existing reviewed '+stage,()=>{
 const result=diagnoseSchema(stageReport(stage));assert.equal(result.accepted,true);assert.equal(result.comparedWith,stage);
 assert(Object.values(result.differences).every(rows=>!rows.length));assert.equal(result.context.completeVisibility,true);
});
function reportedVariation(){
 // Hypothetical fixture for the reported shape; NOT the user's fresh metadata or an admitted contract.
 const r=stageReport();
 r.columns.push({...r.columns.find(c=>c.table_name==='Online_sessions'&&c.column_name==='status_id'),column_name:'request_id'});
 for(const column_name of ['participant_key','Session_id','Luid'])r.columns.push({schema_name:'dbo',table_name:'Session_participants',column_name,type_name:'int',max_length:4,is_nullable:false,is_identity:column_name==='participant_key',is_computed:false,has_default:0});
 r.indexes.push({...r.indexes[0],table_name:'Session_participants',index_name:'PK_FixtureOnly_Participants',column_name:'participant_key'});
 for(const [constraint_name,source_table,source_column,target_table,target_column]of [
  ['FK_OnlineSessions_Request','Online_sessions','request_id','Service_requests','request_id'],
  ['FK_FixtureOnly_ParticipantSession','Session_participants','Session_id','Online_sessions','session_id'],
  ['FK_FixtureOnly_ParticipantUser','Session_participants','Luid','Library_users','luid'],
 ])r.foreignKeys.push({constraint_name,source_schema:'dbo',source_table,source_column,target_schema:'dbo',target_table,target_column,column_ordinal:1,delete_action:'NO_ACTION',update_action:'NO_ACTION',is_disabled:false,is_not_trusted:false});
 for(const[table,column]of [['Online_sessions','note'],['Online_sessions','status_id'],['Service_requests','note'],['Services','note']])Object.assign(r.columns.find(c=>c.table_name===table&&c.column_name===column),{has_default:1,default_constraint:'DF_FixtureOnly_'+table+'_'+column});
 return r;
}
test('reported variation has precise object/default differences and is never silently admitted',()=>{
 const report=reportedVariation(),r=diagnoseSchema(report);
 assert.deepEqual([r.counts.actual.columns,r.counts.actual.indexes,r.counts.actual.foreignKeys,r.counts.actual.defaultColumns],[86,18,27,4]);
 assert.equal(r.context.completeVisibility,true);assert.equal(r.accepted,false);assert.equal(r.recognizedStage,null);
 assert.deepEqual(r.tables.unexpected,['dbo.Session_participants']);
 assert(r.differences.columns.some(d=>d.object==='dbo.Online_sessions.request_id'&&d.issue==='unexpected-object'));
 assert.equal(r.differences.columns.filter(d=>d.property==='has_default').length,4);
 assert.equal(r.differences.foreignKeys.filter(d=>d.issue==='unexpected-object').length,3);
 assert.equal(r.defaults.length,4);assert.throws(()=>detectStage(report),e=>e.status===503);
});
test('harmless extra column/index metadata does not cause a mismatch or expose values',()=>{
 const r=stageReport();r.columns[0].collation_name='not printed';r.indexes[0].extra_metadata='not printed';
 const diagnostic=diagnoseSchema(r);assert.equal(diagnostic.accepted,true);assert(!JSON.stringify(diagnostic).includes('not printed'));
});
test('known missing fields and changed FKs/types/index flags remain distinct from harmless field additions',()=>{
 const r=stageReport();delete r.columns[0].has_default;r.columns[1].max_length=999;r.foreignKeys[0].delete_action='CASCADE';r.indexes[0].is_disabled=true;
 const d=diagnoseSchema(r);assert.equal(d.accepted,false);
 assert(d.differences.columns.some(x=>x.property==='has_default'&&x.actual==='[missing]'));
 assert(d.differences.columns.some(x=>x.property==='max_length'&&x.actual===999));
 assert(d.differences.foreignKeys.some(x=>x.property==='delete_action'&&x.actual==='CASCADE'));
 assert(d.differences.indexes.some(x=>x.property==='is_disabled'&&x.actual===true));
});
test('diagnostics never disclose definitions, hash values, arbitrary application data or malformed names',()=>{
 const r=stageReport('session-mvp-v1'),secrets=['PRIVATE_PASSWORD_VALUE','PRIVATE_CONNECTION_VALUE','PRIVATE_HASH_VALUE'];
 Object.assign(r.columns[0],{default_definition:"('PRIVATE_PASSWORD_VALUE')",password:secrets[0],connectionString:secrets[1]});
 r.checks[0].definition='SECRET_FUNCTION(\'PRIVATE_CONNECTION_VALUE\')=1';r.checks[1].definition_hash=secrets[2];delete r.checks[1].definition;
 r.indexes.find(i=>i.has_filter).filter_definition="name='PRIVATE_PASSWORD_VALUE'; -- unsupported";
 r.columns.push({schema_name:'dbo',table_name:"unsafe 'PRIVATE_PASSWORD_VALUE'",column_name:'x'});
 const d=diagnoseSchema(r,{compareTo:'session-mvp-v1'}),json=JSON.stringify(d);assert.equal(d.accepted,false);
 for(const secret of secrets)assert(!json.includes(secret));assert(!json.includes('SECRET_FUNCTION'));
 assert(d.differences.checks.some(x=>x.issue==='expression-fingerprint-mismatch'));
});
test('incomplete/unsupported reports and wrong database/visibility produce safe diagnostics',()=>{
 for(const r of [null,{},[],{context:{database_name:'private-db-name',can_view_definition:0}}]){
  const d=diagnoseSchema(r);assert.equal(d.accepted,false);assert(!JSON.stringify(d).includes('private-db-name'));assert(d.missingMetadata.length);
 }
 assert.throws(()=>diagnoseSchema(stageReport(),{compareTo:'allow-anything'}));
});
test('counts distinguish composite index/FK rows from actual object counts',()=>{
 const d=diagnoseSchema(stageReport('session-mvp-v1'));
 assert(d.counts.actual.indexColumnRows>d.counts.actual.indexes);assert(d.counts.actual.foreignKeyColumnRows>d.counts.actual.foreignKeys);
});
test('offline CLI prints precise mismatches and returns failure, without invoking SQL',()=>{
 const output=[],report=reportedVariation();const options={readFile:()=>JSON.stringify(report),log:x=>output.push(x),error:x=>output.push(x)};
 assert.equal(main(['local.json'],options),1);assert(output.some(x=>x.includes('columns: expected 82; actual 86')));assert(output.some(x=>x.includes('Online_sessions.request_id')));
 output.length=0;assert.equal(main(['local.json','--json'],options),1);assert.equal(JSON.parse(output[0]).accepted,false);
 options.readFile=()=>JSON.stringify(stageReport());assert.equal(main(['local.json'],options),0);
 options.readFile=()=>JSON.stringify(stageReport('session-mvp-v1'));assert.equal(main(['local.json','--compare','baseline-v1'],options),1);
});
test('CLI file/JSON errors and invalid options never echo file contents, paths or parser snippets',()=>{
 const lines=[],privateText='PRIVATE_LOCAL_CONTENT';
 for(const readFile of [()=>privateText,()=>{throw new Error(privateText);}]){
  assert.equal(main(['private-path.json'],{readFile,log:x=>lines.push(x),error:x=>lines.push(x)}),1);
 }
 assert.equal(main(['local.json','--compare','unknown'],{readFile:()=>JSON.stringify(stageReport()),error:x=>lines.push(x)}),1);
 assert(!lines.join('').includes(privateText));assert(!lines.join('').includes('private-path.json'));
});
test('existing migration caller refuses the reported variation before running any SQL artifact',async()=>{
 const {applyArtifact}=require('../scripts/sql-copy-support');const r=reportedVariation();let batches=0;
 const sql={Request:class{async query(){return{recordsets:[r.columns,r.indexes,r.foreignKeys,r.checks,r.triggers,[r.context]]};}async batch(){batches++;}}};
 await assert.rejects(applyArtifact({},sql,'001-up.sql'),e=>e.status===503);assert.equal(batches,0);
});
test('old export format exposes four historical defaults and separates missing flags from structural changes',()=>{
 const r=stageReport();
 for(const c of r.columns){delete c.has_default;c.default_definition=null;}
 for(const[table,column]of [['Online_sessions','note'],['Online_sessions','status_id'],['Service_requests','note'],['Services','note']])r.columns.find(c=>c.table_name===table&&c.column_name===column).default_definition="('PRIVATE_LEGACY_DEFAULT')";
 for(const i of r.indexes)for(const key of ['is_disabled','is_hypothetical','is_unique_constraint'])delete i[key];
 const d=diagnoseSchema(r);assert.equal(d.accepted,false);assert.equal(d.counts.actual.columns,82);assert.equal(d.counts.actual.defaultColumns,4);
 assert.equal(d.differences.columns.length,82);assert(d.differences.columns.every(x=>x.property==='has_default'&&x.actual==='[missing]'));
 assert.equal(d.differences.indexes.length,51);assert(d.differences.indexes.every(x=>x.actual==='[missing]'));
 assert.equal(d.differences.foreignKeys.length,0);assert.deepEqual(d.tables,{missing:[],unexpected:[]});
 assert(!JSON.stringify(d).includes('PRIVATE_LEGACY_DEFAULT'));
});
