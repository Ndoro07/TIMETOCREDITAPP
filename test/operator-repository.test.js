const {test}=require('node:test');
const assert=require('node:assert/strict');
const contract=require('../backend/database/admin-schema.json');
const {createOperatorRepository,MEMBERS}=require('../backend/operator/repository');
const metadata={columns:contract.columns,foreignKeys:contract.foreignKeys,context:{can_view_definition:1}};
test('all Librarian list and detail queries enforce SQL library scope and parameterize all user values',async()=>{
  const calls=[];
  const repo=createOperatorRepository({inspect:async()=>metadata,query:async(text,params)=>{calls.push({text,params});return[[{total:0}],[]];}});
  for(const resource of ['members','services','requests','volunteers','transactions']){
    const search="'; DELETE FROM Persons; --";
    await repo.list(resource,7,{page:2,pageSize:20,id:99,search,status:resource==='services'||resource==='requests'?'Pending':undefined});
    const {text,params}=calls.at(-1);
    assert.equal(params.libraryId,7);assert.equal(params.id,99);assert.equal(params.offset,20);assert.equal(params.search,search);
    assert(!text.includes(search));assert.match(text,/library_id=@libraryId/);assert.match(text,/id=@id/);assert.match(text,/COUNT\(\*\)/);assert.match(text,/FETCH NEXT @pageSize/);
    assert(!/password|SELECT\s+\*\s+FROM\s+(dbo\.)?Persons/i.test(text));
    if(resource==='members'){
      assert.match(text,/m\.llid AS id,m\.membership_no/);assert.match(text,/l\.library_name,m\.credit_balance,m\.library_id/);
      assert.match(text,/Library_users u JOIN dbo\.Libraryusers_libraries m ON m\.luid=u\.luid/);
      assert.match(text,/JOIN dbo\.Libraries l ON l\.library_id=m\.library_id/);
    }
  }
});
test('dashboard membership count reuses the exact authorized membership source used in the table',async()=>{
  let sql;
  const repo=createOperatorRepository({inspect:async()=>metadata,query:async(text,p)=>{sql=text;assert.deepEqual(p,{libraryId:3});return[[{total_services:0}],[{total_members:8}],[{total_volunteers:2}],[]];}});
  const result=await repo.dashboard(3);assert.equal(result.counts.total_members,8);assert(sql.includes(`WITH members AS (${MEMBERS}) SELECT COUNT(*) AS total_members`));assert.equal(result.sessionAvailability.available,false);
});
for(const scenario of ['verified missing path','metadata unavailable','new unreviewed relationship'])test('Session Reports inspect metadata but never select unscoped records: '+scenario,async()=>{
  let inspected=0;
  const inspect=async()=>{
    inspected++;if(scenario==='metadata unavailable')throw new Error('private');
    if(scenario==='new unreviewed relationship')return{...metadata,columns:[...metadata.columns,{schema_name:'dbo',table_name:'Online_sessions',column_name:'service_id'}],foreignKeys:[...metadata.foreignKeys,{source_schema:'dbo',source_table:'Online_sessions',source_column:'service_id',target_schema:'dbo',target_table:'Services',target_column:'service_id',constraint_name:'new_fk',column_ordinal:1,is_disabled:false,is_not_trusted:false}]};
    return metadata;
  };
  const repo=createOperatorRepository({inspect,query:async()=>{assert.fail('Session data must never be selected');}});
  const result=await repo.list('sessions',1,{page:1,pageSize:20,id:99});assert.equal(inspected,1);assert.equal(result.available,false);assert.deepEqual(result.rows,[]);assert.equal(result.total,null);assert(!JSON.stringify(result).includes('join_link'));
});
test('reports query library-scoped sources only and do not query session data',async()=>{
  const repo=createOperatorRepository({inspect:async()=>metadata,query:async(sql,p)=>{assert.equal(p.libraryId,2);assert(!/FROM\s+(dbo\.)?Online_sessions/i.test(sql));assert.match(sql,/m\.library_id=@libraryId/);return[[],[],[],[],[]];}});
  const report=await repo.reports(2);assert.equal(report.sessionsByStatus,null);assert.equal(report.sessionAvailability.available,false);
});
