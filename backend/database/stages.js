const { AccessError } = require('../auth/authorization');
const { expressionHash } = require('./sql-expression');
const baseline = require('./contracts/baseline-v1.json');
const session = require('./contracts/session-mvp-v1.json');
const collections = ['columns','indexes','foreignKeys','checks','triggers'];
const stages = [baseline, { ...session, ...Object.fromEntries(collections.map((key)=>[key,[...baseline[key],...session[key]]])) }];

function fail() { throw new AccessError('Database structure has changed or metadata access is incomplete. Access requires schema review.',503); }
function definitionMetadata(report) {
  return { ...report,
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
    const observed=report.checks?.some((c)=>Object.hasOwn(c,'definition')) || report.indexes?.some((i)=>Object.hasOwn(i,'filter_definition')) ? definitionMetadata(report):report;
    for(const stage of stages){
      const expected=definitionMetadata(stage);
      if(collections.every((key)=>matches(observed[key],expected[key])))return stage.stage;
    }
  } catch(error) { if(error instanceof AccessError)throw error; }
  fail();
}
function activeSql(stage,alias) {
  if(!['baseline-v1','session-mvp-v1'].includes(stage) || !/^[A-Za-z_][A-Za-z_0-9]*$/.test(alias))fail();
  return stage==='baseline-v1'?'':` AND ${alias}.revoked_at_utc IS NULL AND ${alias}.revoked_by_person_id IS NULL AND ${alias}.revocation_reason IS NULL`;
}
function activeMembership(row,stage) {
  if(stage==='baseline-v1')return !['revoked_at_utc','revoked_by_person_id','revocation_reason'].some((k)=>row[k]!=null);
  if(stage!=='session-mvp-v1')fail();
  return ['revoked_at_utc','revoked_by_person_id','revocation_reason'].every((k)=>Object.hasOwn(row,k)&&row[k]===null);
}
function scopeSql(text,stage) {
  activeSql(stage,'stage_validation');
  const scoped=text.replace(/\/\*active:([A-Za-z_][A-Za-z_0-9]*)\*\//g,(_,alias)=>activeSql(stage,alias))
    .replace(/\/\*state:([A-Za-z_][A-Za-z_0-9]*)\*\//g,(_,alias)=>stage==='baseline-v1'?"'Active'":"CASE WHEN 1=1"+activeSql(stage,alias)+" THEN 'Active' ELSE 'Revoked' END");
  if(/\/\*(?:active|state):/.test(scoped))fail();
  return scoped;
}
module.exports={detectStage,fromRecordsets,definitionMetadata,stages,activeSql,activeMembership,scopeSql};
