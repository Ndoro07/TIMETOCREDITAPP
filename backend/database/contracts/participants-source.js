// SYNTHETIC FIXTURE MODEL ONLY, not a proposed or observed live schema.
// Verified partial facts are overlaid below; all other metadata remains test-only.
// A fresh export (including the backup table) is required for any production contract.
const desktop=require('./desktop-bridge-v1.json');
const verified=require('./participants-verified-partial.json');
const source=structuredClone(desktop);source.stage='desktop-participants-fixture-v1';
delete source.reviewed_export;delete source.source_sha256;
source.review_status='synthetic-fixture-only';source.fixture_only=true;
for(const key of ['columns','indexes','checks','triggers'])source[key]=source[key].filter(r=>r.table_name!=='Sessions_meetings');
source.foreignKeys=source.foreignKeys.filter(r=>r.source_table!=='Sessions_meetings'&&r.target_table!=='Sessions_meetings');
for(const name of ['PARTICIPANT_ID','SESSION_ID','REQUEST_ID'])source.columns.push({schema_name:'dbo',table_name:'Session_participants',column_name:name,type_name:'int',collation_name:null,max_length:4,precision:10,scale:0,is_nullable:false,is_identity:name==='PARTICIPANT_ID',is_computed:false,default_constraint:null,has_default:0});
source.indexes.push({schema_name:'dbo',table_name:'Session_participants',index_name:verified.tables.Session_participants.primary_key.name,is_primary_key:true,is_unique:true,is_unique_constraint:false,has_filter:false,filter_definition:null,is_disabled:false,is_hypothetical:false,type_desc:'CLUSTERED',column_name:'PARTICIPANT_ID',key_ordinal:1,is_included_column:false,is_descending_key:false});
for(const [column,target,key]of [['SESSION_ID','Online_sessions','session_id'],['REQUEST_ID','Service_requests','request_id']])source.foreignKeys.push({constraint_name:verified.tables.Session_participants.foreign_keys.find(f=>f.target_table===target).name,source_schema:'dbo',source_table:'Session_participants',source_column:column,target_schema:'dbo',target_table:target,target_column:key,column_ordinal:1,delete_action:'NO_ACTION',update_action:'NO_ACTION',is_disabled:false,is_not_trusted:false});
// Add the verified pair uniqueness. Physical index properties remain fixture assumptions.
for(const [i,column_name]of verified.tables.Session_participants.unique_constraints[0].columns.entries())source.indexes.push({...source.indexes.find(x=>x.table_name==='Session_participants'),index_name:'UQ_Session_Request',is_primary_key:false,is_unique_constraint:true,type_desc:'NONCLUSTERED',column_name,key_ordinal:i+1});
// Overlay only supplied facts. Unreported collation/default names and other-table
// metadata inherited from desktop are NOT fresh live observations.
for(const [table_name,table]of Object.entries(verified.tables))for(const fact of table.columns){
 let row=source.columns.find(c=>c.table_name===table_name&&c.column_name===fact.column_name);
 if(!row){row={schema_name:'dbo',table_name,column_name:fact.column_name,collation_name:fact.type_name==='varchar'?'SQL_Latin1_General_CP1_CI_AS':null,max_length:4,precision:10,scale:0,is_computed:false,default_constraint:null,has_default:0};source.columns.push(row);}
 for(const key of ['type_name','is_nullable','is_identity','max_length'])if(Object.hasOwn(fact,key))row[key]=fact[key];
 if(fact.type_name==='varchar')row.precision=0;
 if(Object.hasOwn(fact,'default_value'))row.has_default=1;
}
// Semantic defaults are recorded separately: metadata comparison currently knows
// names/presence only, so this is not proof of a live SQL default expression.
source.verified_partial=verified;
module.exports={source};
