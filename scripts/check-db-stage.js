const fs=require('node:fs');
const {detectStage}=require('../backend/database/stages');
if(require.main===module){
 try{
  if(process.argv.length!==3)throw new Error('Usage: node scripts/check-db-stage.js schema-report.json');
  const report=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
  console.log('Recognized complete database stage: '+detectStage(report));
 }catch{console.error('Schema is unknown, partial or not fully visible. Export fresh metadata and review; no SQL was executed.');process.exitCode=1;}
}
