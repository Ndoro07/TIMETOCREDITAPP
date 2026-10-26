// REVIEW ONLY. Deliberately absent from database/stages.js and production capabilities.
const {source}=require('../database/contracts/participants-source');
const contract=structuredClone(source);
contract.stage='participants-session-writer-proposal-v1';
delete contract.reviewed_export;delete contract.source_sha256;
const schema_name='dbo';
function column(table_name,column_name,type_name,{nullable=false,length,scale=0}={}) {
 const sizes={int:4,uniqueidentifier:16,binary:32,datetimeoffset:8,datetime2:7};
 contract.columns.push({schema_name,table_name,column_name,type_name,collation_name:type_name==='varchar'?'SQL_Latin1_General_CP1_CI_AS':null,
  max_length:length??sizes[type_name],precision:type_name==='int'?10:type_name==='datetimeoffset'?26:type_name==='datetime2'?23:0,scale,
  is_nullable:nullable,is_identity:false,is_computed:false,default_constraint:null,has_default:0});
}
const schedule='Session_schedules',binding='Session_request_bindings';
for(const name of ['session_id','service_id','vlid','library_id','created_by_person_id'])column(schedule,name,'int');
column(schedule,'operation_key','uniqueidentifier');column(schedule,'payload_hash','binary');
for(const name of ['starts_at','ends_at'])column(schedule,name,'datetimeoffset');
column(schedule,'lifecycle','varchar',{length:20});column(schedule,'created_at_utc','datetime2',{scale:3});
for(const name of ['participant_id','session_id','request_id','service_id','luid','llid','library_id'])column(binding,name,'int');
column(binding,'released_at_utc','datetime2',{scale:3,nullable:true});column(binding,'released_by_person_id','int',{nullable:true});column(binding,'release_reason','varchar',{length:300,nullable:true});
function index(table_name,index_name,columns,{pk=false,filter=null}={}) {
 columns.forEach((column_name,i)=>contract.indexes.push({schema_name,table_name,index_name,is_primary_key:pk,is_unique:true,is_unique_constraint:false,
  has_filter:!!filter,filter_definition:filter,is_disabled:false,is_hypothetical:false,type_desc:pk?'CLUSTERED':'NONCLUSTERED',column_name,key_ordinal:i+1,is_included_column:false,is_descending_key:false}));
}
index(schedule,'PK_P7W_schedules',['session_id'],{pk:true});index(binding,'PK_P7W_bindings',['participant_id'],{pk:true});
index(schedule,'UX_P7W_operation',['operation_key']);index(schedule,'UX_P7W_scope',['session_id','service_id','library_id']);
index(binding,'UX_P7W_session_request',['session_id','request_id']);index(binding,'UX_P7W_active_request',['request_id'],{filter:'[released_at_utc] IS NULL'});
for(const [table,name,cols] of [
 ['Services','UX_P7W_service_owner',['service_id','vlid']],['Volunteers_libraries','UX_P7W_owner_library',['vlid','library_id']],
 ['Session_participants','UX_P7W_participant',['PARTICIPANT_ID','SESSION_ID','REQUEST_ID']],['Service_requests','UX_P7W_request',['request_id','service_id','luid']],
 ['Libraryusers_libraries','UX_P7W_member',['llid','luid','library_id']],
])index(table,name,cols);
function fk(name,from,cols,to,targets){cols.forEach((source_column,i)=>contract.foreignKeys.push({constraint_name:name,source_schema:'dbo',source_table:from,source_column,
 target_schema:'dbo',target_table:to,target_column:targets[i],column_ordinal:i+1,delete_action:'NO_ACTION',update_action:'NO_ACTION',is_disabled:false,is_not_trusted:false}));}
fk('FK_P7W_session',schedule,['session_id'],'Online_sessions',['session_id']);
fk('FK_P7W_owner',schedule,['service_id','vlid'],'Services',['service_id','vlid']);
fk('FK_P7W_library',schedule,['vlid','library_id'],'Volunteers_libraries',['vlid','library_id']);
fk('FK_P7W_creator',schedule,['created_by_person_id'],'Persons',['person_id']);
fk('FK_P7W_participant',binding,['participant_id','session_id','request_id'],'Session_participants',['PARTICIPANT_ID','SESSION_ID','REQUEST_ID']);
fk('FK_P7W_request',binding,['request_id','service_id','luid'],'Service_requests',['request_id','service_id','luid']);
fk('FK_P7W_member',binding,['llid','luid','library_id'],'Libraryusers_libraries',['llid','luid','library_id']);
fk('FK_P7W_scope',binding,['session_id','service_id','library_id'],schedule,['session_id','service_id','library_id']);
fk('FK_P7W_release_actor',binding,['released_by_person_id'],'Persons',['person_id']);
function check(table_name,constraint_name,definition){contract.checks.push({schema_name,table_name,constraint_name,parent_column_id:0,is_disabled:false,is_not_trusted:false,definition});}
check(schedule,'CK_P7W_interval',"[ends_at]>[starts_at] AND DATEPART(TZOFFSET,[starts_at])=120 AND DATEPART(TZOFFSET,[ends_at])=120 AND CONVERT(date,[starts_at])=CONVERT(date,[ends_at]) AND CONVERT(time,[starts_at])>='10:00' AND CONVERT(time,[ends_at])<='18:00'");
check(schedule,'CK_P7W_lifecycle',"[lifecycle] IN ('Scheduled','Live','Completed','Cancelled')");
check(binding,'CK_P7W_release',"([released_at_utc] IS NULL AND [released_by_person_id] IS NULL AND [release_reason] IS NULL) OR ([released_at_utc] IS NOT NULL AND [released_by_person_id] IS NOT NULL AND [release_reason] IS NOT NULL AND LEN(LTRIM(RTRIM([release_reason])))>0)");
module.exports={source,contract};
