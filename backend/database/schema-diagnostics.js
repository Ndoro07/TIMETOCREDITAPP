// Offline, allowlisted metadata diagnostics. Never authorize a new schema or connect to SQL.
const {stages,detectStage,opaqueDefinitionHash}=require('./stages');
const {extended:attendance,backupFreeParticipants,backupFreeExtended}=require('./contracts/attendance-extension');
const {expressionHash}=require('./sql-expression');
const collections=['columns','indexes','foreignKeys','checks','triggers'];
const identifier=(value)=>typeof value==='string'&&/^[A-Za-z_][A-Za-z_0-9]{0,127}$/.test(value)?value:'[identifier unavailable]';
const name=(row,fields)=>fields.map(field=>identifier(row?.[field])).join('.');
const scalar=(value)=>value===undefined?'[missing]':value===null?null:typeof value==='boolean'?value:typeof value==='number'&&Number.isSafeInteger(value)?value:'[value omitted]';
const ids=new Set(['schema_name','table_name','column_name','index_name','constraint_name','source_schema','source_table','source_column','target_schema','target_table','target_column','trigger_name','default_constraint','collation_name']);
const enumValues=new Set(['int','tinyint','smallint','bigint','bit','varchar','nvarchar','char','nchar','datetime','datetime2','datetimeoffset','date','time','decimal','numeric','float','real','money','smallmoney','uniqueidentifier','binary','varbinary','timestamp','NO_ACTION','CASCADE','SET_NULL','SET_DEFAULT','CLUSTERED','NONCLUSTERED','CLUSTERED COLUMNSTORE','NONCLUSTERED COLUMNSTORE']);
function safeValue(key,value){if(value===undefined||value===null)return scalar(value);return ids.has(key)?identifier(value):['type_name','delete_action','update_action','type_desc'].includes(key)?enumValues.has(value)?value:'[unreviewed metadata value]':scalar(value);}
const shapes={
 columns:{key:r=>name(r,['schema_name','table_name','column_name'])},
 indexes:{key:r=>name(r,['schema_name','table_name','index_name','column_name'])},
 foreignKeys:{key:r=>name(r,['source_schema','source_table','constraint_name'])+':'+scalar(r?.column_ordinal)},
 checks:{key:r=>name(r,['schema_name','table_name','constraint_name'])},
 triggers:{key:r=>name(r,['schema_name','table_name','trigger_name'])},
};
function normalize(row,kind){
 if(!row||typeof row!=='object'||Array.isArray(row))return{};
 const normalized={...row};
 if(kind==='columns'&&Object.hasOwn(row,'default_definition')){
  try{normalized.default_definition_hash=row.default_definition==null?null:opaqueDefinitionHash(row.default_definition);}catch{normalized.default_definition_hash='[unsupported expression]';}
  delete normalized.default_definition;
 }
 if(kind==='checks'&&Object.hasOwn(row,'definition')){
  try{normalized.definition_hash=expressionHash(row.definition);}catch{normalized.definition_hash='[unsupported expression]';}
 }
 if(kind==='indexes'&&Object.hasOwn(row,'filter_definition')){
  try{normalized.filter_hash=row.has_filter?expressionHash(row.filter_definition):null;}catch{normalized.filter_hash='[unsupported expression]';}
 }
 return normalized;
}
const descriptiveFields={
 columns:['schema_name','table_name','column_name','type_name','max_length','precision','scale','is_nullable','is_identity','is_computed','has_default','default_constraint'],
 indexes:['schema_name','table_name','index_name','column_name','key_ordinal','is_primary_key','is_unique','is_unique_constraint','has_filter','is_disabled','is_included_column','is_descending_key','type_desc'],
 foreignKeys:['source_schema','source_table','constraint_name','source_column','target_schema','target_table','target_column','column_ordinal','delete_action','update_action','is_disabled','is_not_trusted'],
 checks:['schema_name','table_name','constraint_name','parent_column_id','is_disabled','is_not_trusted'],
 triggers:['schema_name','table_name','trigger_name','is_disabled'],
};
function description(kind,row){return Object.fromEntries(descriptiveFields[kind].filter(key=>Object.hasOwn(row,key)).map(key=>[key,safeValue(key,row[key])]));}
function differences(kind,actual,expected){
 const remaining=(Array.isArray(actual)?actual:[]).map(row=>normalize(row,kind));
 const result=[];
 for(const item of expected){
  const row=normalize(item,kind),key=shapes[kind].key(row);
  const i=remaining.findIndex(a=>shapes[kind].key(a)===key);
  if(i<0){result.push({object:key,issue:'missing-object',expected:description(kind,row)});continue;}
  const [observed]=remaining.splice(i,1);
  for(const property of Object.keys(row)){
   if(['definition','filter_definition'].includes(property)||row[property]===observed[property])continue;
   if(['definition_hash','filter_hash','default_definition_hash'].includes(property))result.push({object:key,issue:'expression-fingerprint-mismatch',property,detail:observed[property]===undefined?'missing fingerprint or definition':observed[property]==='[unsupported expression]'?'unsupported expression syntax':'fingerprint differs'});
   else result.push({object:key,issue:'property-mismatch',property,expected:safeValue(property,row[property]),actual:safeValue(property,observed[property])});
  }
 }
 for(const row of remaining)result.push({object:shapes[kind].key(row),issue:'unexpected-object',actual:description(kind,row)});
 return result;
}
const hasDefault=c=>c?.has_default===1||c?.has_default===true||typeof c?.default_constraint==='string'||c?.default_definition!=null;
function counts(report){
 const list=key=>Array.isArray(report?.[key])?report[key]:[];
 return{tables:new Set(list('columns').map(r=>name(r,['schema_name','table_name']))).size,columns:list('columns').length,
  indexes:new Set(list('indexes').map(r=>name(r,['schema_name','table_name','index_name']))).size,indexColumnRows:list('indexes').length,
  foreignKeys:new Set(list('foreignKeys').map(r=>name(r,['source_schema','source_table','constraint_name']))).size,foreignKeyColumnRows:list('foreignKeys').length,
  checks:list('checks').length,triggers:list('triggers').length,defaultColumns:list('columns').filter(hasDefault).length};
}
function diagnoseSchema(report,{compareTo}={}){
 if(compareTo!==undefined&&!stages.some(s=>s.stage===compareTo))throw new Error('Unsupported comparison contract');
 let recognizedStage=null;try{recognizedStage=detectStage(report);}catch{/* Strict admission remains unchanged. */}
 const matchedStage=compareTo||recognizedStage||'baseline-v1';
 const noBackup=Array.isArray(report?.columns)&&
   !report.columns.some(row=>row.schema_name==='dbo'&&row.table_name==='Sessions_meetings_backup');
 const attendancePresent=Array.isArray(report?.columns)&&
   report.columns.some(row=>row.schema_name==='dbo'&&row.table_name==='Session_credit_settlements');
 // For an unrecognized schema, compare with its closest structural candidate
 // for diagnostic purposes only. This never changes detectStage admission.
 const candidate=attendancePresent?(noBackup?backupFreeExtended:attendance)
   :noBackup&&Array.isArray(report?.columns)&&report.columns.some(row=>
       row.schema_name==='dbo'&&row.table_name==='Session_participants')
     ?backupFreeParticipants:null;
 const expected=compareTo?stages.find(s=>s.stage===compareTo)
   :recognizedStage==='desktop-participants-v1'&&candidate?candidate
     :recognizedStage?stages.find(s=>s.stage===matchedStage)
     :candidate||stages.find(s=>s.stage===matchedStage);
 const tables=rows=>[...new Set(rows.map(r=>name(r,['schema_name','table_name'])))].sort();
 const expectedTables=tables(expected.columns),actualTables=tables(Array.isArray(report?.columns)?report.columns:[]);
 const defaults=(Array.isArray(report?.columns)?report.columns:[]).filter(hasDefault)
  .map(c=>({column:name(c,['schema_name','table_name','column_name']),constraint:c.default_constraint==null?'[name not supplied]':identifier(c.default_constraint),semantics:'not established; definitions/values omitted'}));
 const missingMetadata=collections.filter(key=>!Array.isArray(report?.[key]));
 const allDifferences=Object.fromEntries(collections.map(kind=>[kind,differences(kind,report?.[kind],expected[kind])]));
 const exact=collections.every(kind=>allDifferences[kind].length===0);
 const stageMatches=recognizedStage===expected.stage||
   (!compareTo&&recognizedStage==='desktop-participants-v1'&&expected.stage==='desktop-attendance-v1');
 const output={recognizedStage,comparedWith:expected.stage,accepted:Boolean(recognizedStage)&&stageMatches&&exact,
  context:{expectedDatabase:report?.context?.database_name==='TIMETOCREDITDB',completeVisibility:report?.context?.can_view_definition===1},
  counts:{expected:counts(expected),actual:counts(report)},missingMetadata,
  tables:{missing:expectedTables.filter(t=>!actualTables.includes(t)),unexpected:actualTables.filter(t=>!expectedTables.includes(t))},
  defaults, differences:allDifferences,
  note:'Extra metadata fields alone do not change admission. Missing or changed contracted fields and unexpected objects still fail. This report neither approves a variant nor changes SQL.'};
 return output;
}
module.exports={diagnoseSchema};
