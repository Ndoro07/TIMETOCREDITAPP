const { AccessError } = require('../auth/authorization');
const { expressionHash } = require('./sql-expression');
const { createHash } = require('node:crypto');
const baseline = require('./contracts/baseline-v1.json');
const session = require('./contracts/session-mvp-v1.json');
const desktop = require('./contracts/desktop-bridge-v1.json');
const reviewedParticipants = require('./contracts/desktop-participants-v1.json');
const {extended:reviewedAttendanceExtension,backupFreeParticipants,backupFreeExtended}=require('./contracts/attendance-extension');
const {source:participants}=require('./contracts/participants-source');
const collections = ['columns','indexes','foreignKeys','checks','triggers'];
const stages = [baseline, { ...session, ...Object.fromEntries(collections.map((key)=>[key,[...baseline[key],...session[key]]])) }, desktop, reviewedParticipants];

function fail() { throw new AccessError('Database structure has changed or metadata access is incomplete. Access requires schema review.',503); }
function opaqueDefinitionHash(definition) {
  if (typeof definition !== 'string' || !definition.trim()) throw new Error('Missing SQL definition');
  return createHash('sha256').update(definition.replace(/\r\n/g,'\n').trim(),'utf8').digest('hex');
}
function definitionMetadata(report) {
  return { ...report,
    columns: report.columns.map((row)=>{
      const {default_definition,...column}=row;
      return Object.hasOwn(row,'default_definition')
        ?{...column,default_definition_hash:default_definition==null?null:opaqueDefinitionHash(default_definition)}
        :column;
    }),
    indexes: report.indexes.map(({filter_definition,...index})=>({...index,filter_hash:index.has_filter?expressionHash(filter_definition):null})),
    checks: report.checks.map(({definition,...check})=>({...check,definition_hash:expressionHash(definition)})),
  };
}
function fromRecordsets(recordsets) {
  const [columns,indexes,foreignKeys,checks,triggers,context]=recordsets;
  return {columns,indexes,foreignKeys,checks,triggers,context:context?.[0]};
}
function matches(actual, expected) {
  if (!Array.isArray(actual) || actual.length!==expected.length) return false;
  // Consume matches to reject duplicates, even when metadata ordering changes.
  const remaining=[...actual];
  for(const row of expected){const i=remaining.findIndex((a)=>Object.keys(row).every((key)=>a[key]===row[key]));if(i<0)return false;remaining.splice(i,1);}
  return true;
}
function detectStage(input) {
  try {
    const report=Array.isArray(input)?fromRecordsets(input):input;
    if(report?.context?.database_name!==baseline.database || report.context.can_view_definition!==1)fail();
    // Hash definitions in memory for live/raw metadata; exports contain hashes only.
    const observed=report.columns?.some((c)=>Object.hasOwn(c,'default_definition')) || report.checks?.some((c)=>Object.hasOwn(c,'definition')) || report.indexes?.some((i)=>Object.hasOwn(i,'filter_definition')) ? definitionMetadata(report):report;
    // The reviewed additive attendance contract is a permitted *exact* extension.
    // Existing library/service/session paths continue to use participant-stage
    // column rules, while Phase 8 writers separately require the new tables.
    for(const stage of [...stages,reviewedAttendanceExtension,backupFreeParticipants,backupFreeExtended]){
      // Only reviewed participant metadata may use the V2 collation-bound stage.
      // Historical contracts retain their existing exact matching behavior.
      if (stage.database_collation && report.context.database_collation!==stage.database_collation) continue;
      const expected=definitionMetadata(stage);
      if(collections.every((key)=>matches(observed[key],expected[key])))return stage.stage==='desktop-attendance-v1'?'desktop-participants-v1':stage.stage;
    }
  } catch(error) { if(error instanceof AccessError)throw error; }
  fail();
}
// Separate stricter gate for attendance / credit writes: the original
// participant schema by itself must never enable Phase 8 payments.
function verifyAttendanceStage(input){
  const report=Array.isArray(input)?fromRecordsets(input):input;
  if(report?.context?.database_name!==reviewedAttendanceExtension.database||
     report?.context?.database_collation!==reviewedAttendanceExtension.database_collation||
     report?.context?.can_view_definition!==1)fail();
  const observed=report.columns?.some(c=>Object.hasOwn(c,'default_definition'))||
      report.checks?.some(c=>Object.hasOwn(c,'definition'))||
      report.indexes?.some(i=>Object.hasOwn(i,'filter_definition'))?definitionMetadata(report):report;
  const accepted=[reviewedAttendanceExtension,backupFreeExtended].some(contract=>{
    const expected=definitionMetadata(contract);
    return collections.every(key=>matches(observed[key],expected[key]));
  });
  if(!accepted)fail();
  return 'desktop-attendance-v1';
}
function verifyParticipantFixture(input){
 const report=Array.isArray(input)?fromRecordsets(input):input;
 if(report?.context?.database_name!==participants.database||report.context.can_view_definition!==1)fail();
 const observed=definitionMetadata(report),expected=definitionMetadata(participants);
 if(!collections.every(k=>matches(observed[k],expected[k])))fail();
 return participants.stage;
}
// Explicit policies for each complete reviewed shape; never infer from arbitrary columns.
const policies=Object.freeze({
  'baseline-v1':Object.freeze({membershipRevocation:false,bridgeHistory:false}),
  'session-mvp-v1':Object.freeze({membershipRevocation:true,bridgeHistory:false}),
  'desktop-bridge-v1':Object.freeze({membershipRevocation:false,bridgeHistory:true}),
  // Exact V2 participant stage; session writes remain independently disabled.
  'desktop-participants-v1':Object.freeze({membershipRevocation:false,bridgeHistory:false,participantHistory:true}),
});
function stagePolicy(stage){if(!Object.hasOwn(policies,stage))fail();return policies[stage];}
function stageContract(stage){const contract=[...stages,participants].find(s=>s.stage===stage);if(!contract)fail();return contract;}
function activeSql(stage,alias) {
  const policy=stagePolicy(stage);
  if(!/^[A-Za-z_][A-Za-z_0-9]*$/.test(alias))fail();
  return !policy.membershipRevocation?'':` AND ${alias}.revoked_at_utc IS NULL AND ${alias}.revoked_by_person_id IS NULL AND ${alias}.revocation_reason IS NULL`;
}
function activeMembership(row,stage) {
  const fields=['revoked_at_utc','revoked_by_person_id','revocation_reason'];
  return stagePolicy(stage).membershipRevocation
    ?fields.every(k=>Object.hasOwn(row,k)&&row[k]===null)
    :!fields.some(k=>row[k]!=null);
}
function scopeSql(text,stage) {
  activeSql(stage,'stage_validation');
  const scoped=text.replace(/\/\*active:([A-Za-z_][A-Za-z_0-9]*)\*\//g,(_,alias)=>activeSql(stage,alias))
    .replace(/\/\*state:([A-Za-z_][A-Za-z_0-9]*)\*\//g,(_,alias)=>!stagePolicy(stage).membershipRevocation?"'Active'":"CASE WHEN 1=1"+activeSql(stage,alias)+" THEN 'Active' ELSE 'Revoked' END");
  if(/\/\*(?:active|state):/.test(scoped))fail();
  return scoped;
}
module.exports={verifyParticipantFixture,verifyAttendanceStage,detectStage,fromRecordsets,definitionMetadata,opaqueDefinitionHash,stages,stagePolicy,stageContract,activeSql,activeMembership,scopeSql};
