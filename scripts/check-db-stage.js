const fs=require('node:fs');
const {diagnoseSchema}=require('../backend/database/schema-diagnostics');
function main(args=process.argv.slice(2),{readFile=fs.readFileSync,log=console.log,error=console.error}={}){
 try{
  const [file,...options]=args;let compareTo,json=false;
  if(!file||file.startsWith('--'))throw new Error('Usage');
  for(let i=0;i<options.length;i++){
   if(options[i]==='--json'&&!json)json=true;
   else if(options[i]==='--compare'&&compareTo===undefined&&options[i+1])compareTo=options[++i];
   else throw new Error('Usage');
  }
  const result=diagnoseSchema(JSON.parse(readFile(file,'utf8')),{compareTo});
  if(json)log(JSON.stringify(result,null,2));
  else{
   log(result.accepted?'Recognized complete database stage: '+result.recognizedStage:'Schema is unknown, partial or not fully visible; admission remains denied.');
   log('Comparison: '+result.comparedWith);
   for(const[key,expected]of Object.entries(result.counts.expected))log(`${key}: expected ${expected}; actual ${result.counts.actual[key]}`);
   if(!result.context.expectedDatabase)log('Database identity is missing or unexpected.');
   if(!result.context.completeVisibility)log('VIEW DEFINITION is missing or not confirmed.');
   for(const key of result.missingMetadata)log('Missing metadata collection: '+key);
   for(const [kind,items]of Object.entries(result.differences))for(const item of items)log(kind+': '+JSON.stringify(item));
   for(const item of result.defaults)log('default: '+JSON.stringify(item));
   log(result.note);
  }
  return result.accepted?0:1;
 }catch{
  error('Unable to inspect local metadata. Usage: npm run check:db-stage -- report.json [--compare baseline-v1|session-mvp-v1|desktop-bridge-v1] [--json]. No SQL was executed; file contents/errors are withheld.');
  return 1;
 }
}
if(require.main===module)process.exitCode=main();
module.exports={main};
