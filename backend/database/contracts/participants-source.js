// SYNTHETIC FIXTURE MODEL ONLY, not a proposed or observed live schema.
// Concrete types/casing/identity/nullability/names below support isolated tests only.
// A fresh export (including the backup table) is required for any production contract.
const desktop=require('./desktop-bridge-v1.json');
const source=structuredClone(desktop);source.stage='desktop-participants-v1';
delete source.reviewed_export;delete source.source_sha256;
source.review_status='synthetic-fixture-only';source.fixture_only=true;
for(const key of ['columns','indexes','checks','triggers'])source[key]=source[key].filter(r=>r.table_name!=='Sessions_meetings');
source.foreignKeys=source.foreignKeys.filter(r=>r.source_table!=='Sessions_meetings'&&r.target_table!=='Sessions_meetings');
for(const name of ['PARTICIPANT_ID','SESSION_ID','REQUEST_ID'])source.columns.push({schema_name:'dbo',table_name:'Session_participants',column_name:name,type_name:'int',collation_name:null,max_length:4,precision:10,scale:0,is_nullable:false,is_identity:name==='PARTICIPANT_ID',is_computed:false,default_constraint:null,has_default:0});
source.indexes.push({schema_name:'dbo',table_name:'Session_participants',index_name:'FIXTURE_PK_Session_participants',is_primary_key:true,is_unique:true,is_unique_constraint:false,has_filter:false,filter_definition:null,is_disabled:false,is_hypothetical:false,type_desc:'CLUSTERED',column_name:'PARTICIPANT_ID',key_ordinal:1,is_included_column:false,is_descending_key:false});
for(const [column,target,key]of [['SESSION_ID','Online_sessions','session_id'],['REQUEST_ID','Service_requests','request_id']])source.foreignKeys.push({constraint_name:'FIXTURE_FK_Session_participants_'+target,source_schema:'dbo',source_table:'Session_participants',source_column:column,target_schema:'dbo',target_table:target,target_column:key,column_ordinal:1,delete_action:'NO_ACTION',update_action:'NO_ACTION',is_disabled:false,is_not_trusted:false});
module.exports={source};
