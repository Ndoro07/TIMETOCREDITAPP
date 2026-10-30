'use strict';
// Exact, additive extension for Phase 8. Never infer table shapes from names:
// any unexpected column/index/FK/check/trigger still fails the full-stage gate.
const base=require('./desktop-participants-v1.json');
const PREFIX='Session_';
const intColumn=(table_name,column_name)=>({
  schema_name:'dbo',table_name,column_name,type_name:'int',collation_name:null,
  max_length:4,precision:10,scale:0,is_nullable:false,is_identity:false,
  is_computed:false,default_constraint:null,has_default:0,
  identity_seed:null,identity_increment:null,default_definition_hash:null,
});
const identityColumn=(table,column)=>({
  ...intColumn(table,column),is_identity:true,identity_seed:'1',identity_increment:'1',
});
const otherColumn=(table,column,type,length,precision)=>({
  ...intColumn(table,column),type_name:type,max_length:length,precision,
});
const columnDefinitions=Object.freeze({
  Session_attendance:[
    ['attendance_id','identity'],['participant_id','int'],['attended','bit'],
    ['confirmed_by_operator_id','int'],['confirmed_at_utc','datetime2']
  ],
  Session_credit_settlements:[
    ['settlement_id','identity'],['attendance_id','int'],['spent_transaction_id','int'],
    ['earned_transaction_id','int'],['llid','int'],
    ['vlid','int'],['credit_amount','int'],
    ['operator_id','int'],['processed_at','datetime2'],
  ],
});
const extraColumns=Object.entries(columnDefinitions).flatMap(([table,fields])=>fields.map(([column,type])=>
  type==='identity'?identityColumn(table,column):
  type==='int'?intColumn(table,column):
  type==='bit'?otherColumn(table,column,'bit',1,1):
  otherColumn(table,column,'datetime2',6,19)
));
const index=(table,index_name,column,{primary=false}={})=>({
  schema_name:'dbo',table_name:table,index_name,is_primary_key:primary,
  is_unique:true,is_unique_constraint:!primary,has_filter:false,
  is_disabled:false,is_hypothetical:false,
  type_desc:primary?'CLUSTERED':'NONCLUSTERED',column_name:column,
  key_ordinal:1,is_included_column:false,is_descending_key:false,filter_hash:null,
});
const extraIndexes=[
  index('Session_attendance','PK_Session_attendance','attendance_id',{primary:true}),
  index('Session_attendance','UQ_Session_attendance_participant','participant_id'),
  index('Session_credit_settlements','PK_Session_credit_settlements','settlement_id',{primary:true}),
  index('Session_credit_settlements','UQ_Session_settlements_attendance','attendance_id'),
  index('Session_credit_settlements','UQ_Session_settlements_spent','spent_transaction_id'),
  index('Session_credit_settlements','UQ_Session_settlements_earned','earned_transaction_id'),
];
const fk=(name,source_table,source_column,target_table,target_column)=>({
  constraint_name:name,source_schema:'dbo',source_table,source_column,
  target_schema:'dbo',target_table,target_column,column_ordinal:1,
  delete_action:'NO_ACTION',update_action:'NO_ACTION',is_disabled:false,is_not_trusted:false,
});
const extraForeignKeys=[
  fk('FK_Session_attendance_participant','Session_attendance','participant_id','Session_participants','PARTICIPANT_ID'),
  fk('FK_Session_attendance_operator','Session_attendance','confirmed_by_operator_id','Operators','operator_id'),
  fk('FK_Session_settlements_attendance','Session_credit_settlements','attendance_id','Session_attendance','attendance_id'),
  fk('FK_Session_settlements_spent','Session_credit_settlements','spent_transaction_id','Transactions','transaction_id'),
  fk('FK_Session_settlements_earned','Session_credit_settlements','earned_transaction_id','Transactions','transaction_id'),
  fk('FK_Session_settlements_learner','Session_credit_settlements','llid','Libraryusers_libraries','llid'),
  fk('FK_Session_settlements_volunteer','Session_credit_settlements','vlid','Volunteers_libraries','vlid'),
  fk('FK_Session_settlements_operator','Session_credit_settlements','operator_id','Operators','operator_id'),
];
const extended=Object.freeze({
  ...base,stage:'desktop-attendance-v1',
  columns:[...base.columns,...extraColumns],
  indexes:[...base.indexes,...extraIndexes],
  foreignKeys:[...base.foreignKeys,...extraForeignKeys],
  checks:[...base.checks],
  triggers:[...base.triggers],
});

// Explicitly reviewed structural variant: the unused legacy backup table was
// dropped, while every active table, constraint and definition remains exactly
// as approved. The original contracts stay valid for older databases.
const BACKUP_TABLE='Sessions_meetings_backup';
function withoutBackup(contract){
  const columns=contract.columns.filter(row=>row.schema_name==='dbo' && row.table_name===BACKUP_TABLE);
  const expected=['note','request_id','service_id','session_id','sr_id','status_id'];
  if(JSON.stringify(columns.map(row=>row.column_name).sort())!==JSON.stringify(expected))
    throw new Error('Unexpected legacy backup table definition');
  if(contract.indexes.some(row=>row.table_name===BACKUP_TABLE)||
      contract.checks.some(row=>row.table_name===BACKUP_TABLE)||
      contract.triggers.some(row=>row.table_name===BACKUP_TABLE)||
      contract.foreignKeys.some(row=>row.source_table===BACKUP_TABLE||row.target_table===BACKUP_TABLE))
    throw new Error('Backup table has relationships or constraints that require separate review');
  return Object.freeze({
    ...contract,
    columns:Object.freeze(contract.columns.filter(row=>!(row.schema_name==='dbo'&&row.table_name===BACKUP_TABLE))),
  });
}
const backupFreeParticipants=withoutBackup(base);
const backupFreeExtended=withoutBackup(extended);
module.exports={extended,backupFreeParticipants,backupFreeExtended,extraColumns,extraIndexes,extraForeignKeys,columnDefinitions};

