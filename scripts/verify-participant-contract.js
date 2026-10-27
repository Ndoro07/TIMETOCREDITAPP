'use strict';
// Local-only verification against a reviewed, immutable structural contract.
// This script never connects to SQL Server or prints private report contents.
const fs=require('node:fs');
const {createHash}=require('node:crypto');
const assert=require('node:assert/strict');
const {assertSafeReport}=require('./inspect-db');
const {detectStage}=require('../backend/database/stages');
const contract=require('../backend/database/contracts/desktop-participants-v1.json');
const collections=['columns','indexes','foreignKeys','checks','triggers'];

function canonical(rows){
  return rows.map(row=>JSON.stringify(Object.fromEntries(
    Object.entries(row).sort(([a],[b])=>a.localeCompare(b))
  ))).sort();
}
function verifyStructure(report){
  assertSafeReport(report);
  assert.equal(report.context.database_name,contract.database);
  assert.equal(report.context.database_collation,contract.database_collation);
  assert.equal(report.context.can_view_definition,1);
  assert.equal(report.metadata_format_version,contract.metadata_format_version);
  assert.equal(report.definition_hash_version,contract.definition_hash_version);
  for(const key of collections) assert.deepEqual(canonical(report[key]),canonical(contract[key]));
  assert.equal(detectStage(report),contract.stage);
  return contract.stage;
}
function verifyFile(filename){
  const bytes=fs.readFileSync(filename);
  const hash=createHash('sha256').update(bytes).digest('hex');
  if(hash!==contract.source_sha256)throw new Error('The report is not the reviewed source export.');
  const report=JSON.parse(bytes.toString('utf8'));
  return verifyStructure(report);
}
if(require.main===module){
  try{
    if(process.argv.length!==3)throw new Error('A local report path is required.');
    const stage=verifyFile(process.argv[2]);
    console.log('Reviewed private metadata matches exact contract: '+stage+'. No SQL or records were changed.');
  }catch{
    console.error('Review failed: report differs from the reviewed V2 source or is unreadable. No SQL was executed.');
    process.exitCode=1;
  }
}
module.exports={canonical,verifyStructure,verifyFile};
