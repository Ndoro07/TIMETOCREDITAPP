'use strict';
// Tests contain the reviewed structural contract only. The private export, credentials
// and application records must never be committed.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {detectStage,stagePolicy,stageContract}=require('../backend/database/stages');
const {diagnoseSchema}=require('../backend/database/schema-diagnostics');
const reviewed=require('../backend/database/contracts/desktop-participants-v1.json');

function report(){
  return {
    metadata_only:true,sql_definitions_omitted:true,
    metadata_format_version:2,definition_hash_version:2,
    context:{database_name:'TIMETOCREDITDB',database_collation:reviewed.database_collation,can_view_definition:1},
    columns:structuredClone(reviewed.columns),
    indexes:structuredClone(reviewed.indexes),
    foreignKeys:structuredClone(reviewed.foreignKeys),
    checks:structuredClone(reviewed.checks),
    triggers:structuredClone(reviewed.triggers)
  };
}
test('reviewed participant contract has exact observed structural boundaries',()=>{
  assert.equal(reviewed.stage,'desktop-participants-v1');
  assert.equal(reviewed.database,'TIMETOCREDITDB');
  assert.equal(reviewed.source_sha256,'ed7943658ffd385248c9c324fc36ef3c6c6a71f20407aacd547e1cf14d12a82e');
  assert.equal(reviewed.database_collation,'SQL_Latin1_General_CP1_CI_AS');
  assert.equal(reviewed.metadata_format_version,2);
  assert.equal(reviewed.columns.length,93);
  assert.equal(reviewed.indexes.length,21);
  assert.equal(reviewed.foreignKeys.length,26);
  assert.equal(reviewed.checks.length,0);
  assert.equal(reviewed.triggers.length,0);
  assert.equal(new Set(reviewed.columns.map(c=>c.schema_name+'.'+c.table_name)).size,20);
  assert.equal(reviewed.columns.filter(c=>c.table_name==='Session_participants').length,3);
  assert.equal(reviewed.columns.filter(c=>c.table_name==='Sessions_meetings_backup').length,6);
  assert(!reviewed.columns.some(c=>c.table_name==='Sessions_meetings'));
  assert.deepEqual(reviewed.columns.filter(c=>c.table_name==='Session_participants').map(c=>c.column_name),
    ['PARTICIPANT_ID','SESSION_ID','REQUEST_ID']);
  assert.deepEqual(reviewed.indexes.filter(i=>i.index_name==='UQ_Session_Request').map(i=>i.column_name),
    ['SESSION_ID','REQUEST_ID']);
  for(const fk of reviewed.foreignKeys) {assert.equal(fk.is_disabled,false);assert.equal(fk.is_not_trusted,false);assert.equal(fk.delete_action,'NO_ACTION');}
  assert.equal(reviewed.columns.filter(c=>c.has_default).length,4);
  for(const c of reviewed.columns){
    assert.equal(c.identity_seed,c.is_identity?'1':null);
    assert.equal(c.identity_increment,c.is_identity?'1':null);
    assert.equal(c.default_definition_hash===null,c.has_default===0);
    if(c.has_default)assert.match(c.default_definition_hash,/^[a-f0-9]{64}$/);
    assert(!Object.hasOwn(c,'default_definition'));
  }
  assert.equal(stageContract('desktop-participants-v1'),reviewed);
});
test('reviewed participant metadata is exactly admitted and supports read-only scope',()=>{
  assert.equal(detectStage(report()),'desktop-participants-v1');
  const reordered=report();
  for(const kind of ['columns','indexes','foreignKeys','checks','triggers'])reordered[kind].reverse();
  assert.equal(detectStage(reordered),'desktop-participants-v1');
  assert.deepEqual(stagePolicy('desktop-participants-v1'),
    {membershipRevocation:false,bridgeHistory:false,participantHistory:true});
  const diagnosis=diagnoseSchema(report(),{compareTo:'desktop-participants-v1'});
  assert.equal(diagnosis.accepted,true);
  assert.deepEqual(diagnosis.tables.missing,[]);
  assert.deepEqual(diagnosis.tables.unexpected,[]);
  assert.equal(Object.values(diagnosis.differences).reduce((n,list)=>n+list.length,0),0);
});
const rejections={
  'unreviewed database collation':r=>{r.context.database_collation='Latin1_General_100_CI_AS';},
  'missing definition permission':r=>{r.context.can_view_definition=0;},
  'wrong database':r=>{r.context.database_name='AnotherDB';},
  'removed participant column':r=>{r.columns=r.columns.filter(c=>!(c.table_name==='Session_participants'&&c.column_name==='REQUEST_ID'));},
  'added unexpected column':r=>{r.columns.push({...r.columns[0],column_name:'unexpected'});},
  'removed historical backup':r=>{r.columns=r.columns.filter(c=>c.table_name!=='Sessions_meetings_backup');},
  'reintroduced old bridge':r=>{r.columns.push({...r.columns[0],table_name:'Sessions_meetings'});},
  'changed primary key':r=>{r.indexes.find(i=>i.table_name==='Session_participants'&&i.is_primary_key).index_name='wrong';},
  'weakened participant pair uniqueness':r=>{r.indexes.find(i=>i.index_name==='UQ_Session_Request').is_unique=false;},
  'untrusted FK':r=>{r.foreignKeys.find(f=>f.source_table==='Session_participants').is_not_trusted=true;},
  'cascading FK':r=>{r.foreignKeys.find(f=>f.source_table==='Session_participants').delete_action='CASCADE';},
  'missing FK':r=>{r.foreignKeys=r.foreignKeys.filter(f=>f.constraint_name!=='FK_Participants_Request');},
  'changed status default fingerprint':r=>{r.columns.find(c=>c.table_name==='Online_sessions'&&c.column_name==='status_id').default_definition_hash='0'.repeat(64);},
  'changed status default name':r=>{r.columns.find(c=>c.table_name==='Online_sessions'&&c.column_name==='status_id').default_constraint='unreviewed';},
  'changed identity increment':r=>{r.columns.find(c=>c.table_name==='Session_participants'&&c.column_name==='PARTICIPANT_ID').identity_increment='2';},
  'unexpected trigger':r=>{r.triggers.push({schema_name:'dbo',table_name:'Services',trigger_name:'new_trigger',is_disabled:false});}
};
for(const [reason,mutate]of Object.entries(rejections)){
  test('participant schema refuses '+reason,()=>{
    const changed=report();mutate(changed);
    assert.throws(()=>detectStage(changed),error=>error.status===503);
    assert.equal(diagnoseSchema(changed,{compareTo:'desktop-participants-v1'}).accepted,false);
  });
}
test('the source remains read-only with Phase 7 writes closed',()=>{
  const flags=require('../backend/config/phase7');
  const approval=require('../backend/config/session-writer-approval');
  assert(Object.values(flags).every(v=>v===false));
  assert.equal(approval.approved,false);
});

test('local contract-verifier accepts only matching safe structure',()=>{
  const {verifyStructure}=require('../scripts/verify-participant-contract');
  assert.equal(verifyStructure(report()),'desktop-participants-v1');
  const changed=report();
  changed.foreignKeys.find(fk=>fk.source_table==='Session_participants').is_disabled=true;
  assert.throws(()=>verifyStructure(changed));
  const unsafe=report();
  unsafe.columns[0].default_definition="SELECT SECRET";
  assert.throws(()=>verifyStructure(unsafe));
});
