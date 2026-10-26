const {test}=require('node:test');
const assert=require('node:assert/strict');
const {sqlArtifactText}=require('../scripts/sql-artifact-text');
const {artifacts}=require('../scripts/prepare-session-migration');
test('Windows checkouts preserve generated SQL while real drift remains detectable',()=>{
  for(const sql of Object.values(artifacts())){
    assert.equal(sqlArtifactText(sql.replace(/\n/g,'\r\n')),sql);
    assert.notEqual(sqlArtifactText(sql.replace('THROW 51000','THROW 51001')),sql);
    assert.notEqual(sqlArtifactText(sql+'\r'),sql);
  }
});
