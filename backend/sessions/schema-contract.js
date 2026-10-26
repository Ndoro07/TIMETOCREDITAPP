// Candidate schema checker shared by guarded execution and disposable rehearsal.
const {fromRecordsets}=require('../database/stages');
const {expressionHash}=require('../database/sql-expression');
const approvedContract=null; // No fresh reviewed metadata exists for the new structure.
function assertCandidate(recordsets,contract=approvedContract){
 if(!contract)throw Error('A fresh reviewed participant schema contract is required.');
 const definitions=report=>({...report,
  indexes:report.indexes.map(({filter_definition,...row})=>({...row,filter_hash:row.has_filter?expressionHash(filter_definition):null})),
  checks:report.checks.map(({definition,...row})=>({...row,definition_hash:expressionHash(definition,{temporalProposal:true})})),
 });
 const actual=definitions(fromRecordsets(recordsets)),expected=definitions(contract);
 if(actual.context?.database_name!==contract.database||actual.context.can_view_definition!==1)throw Error('Incomplete metadata');
 for(const key of ['columns','indexes','foreignKeys','checks','triggers']){
  const remaining=[...actual[key]];
  for(const row of expected[key]){const i=remaining.findIndex(a=>Object.keys(row).every(k=>a[k]===row[k]));if(i<0)throw Error('Proposed target contract mismatch: '+key);remaining.splice(i,1);}
  if(remaining.length)throw Error('Unexpected target metadata: '+key);
 }
}
module.exports={assertCandidate};
