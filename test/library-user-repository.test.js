const {test}=require('node:test');const assert=require('node:assert/strict');
const contract=require('../backend/database/admin-schema.json');const {createLibraryUserRepository,SERVICES,REQUESTS,CREDITS}=require('../backend/library-user/repository');
const metadata={context:{database_name:'TIMETOCREDITDB',can_view_definition:1},columns:contract.columns,foreignKeys:contract.foreignKeys};
const statuses=[{status_id:91,status_name:' Approved '},{status_id:92,status_name:'Pending'}];
test('service lists/details resolve Approved IDs and repeat membership, approval, uniqueness and typed filter guards',async()=>{
  const calls=[],repo=createLibraryUserRepository({query:async(sql,p)=>{calls.push({sql,p});return sql==='SELECT status_id,status_name FROM dbo.Statuses;'?[statuses]:[[{total:0}],[]];}});
  const search="'; DELETE FROM Persons; --";await repo.list('services',10,2,{page:2,pageSize:20,search,categoryId:2,id:9});
  const {sql,p}=calls.at(-1);assert.deepEqual(p,{personId:10,libraryId:2,search,offset:20,pageSize:20,approvedStatusId:91,id:9,categoryId:2});
  assert.match(sql,/s.status_id=@approvedStatusId/);assert.match(sql,/LOWER\(LTRIM\(RTRIM\(st.status_name\)\)\)='approved'/);assert.match(sql,/current_status.status_name/);
  assert.match(sql,/um.library_id=vl.library_id/);assert.match(sql,/u.person_id=@personId/);assert.match(sql,/vl.library_id=@libraryId/);assert.match(sql,/category_id=@categoryId/);assert.match(sql,/id=@id/);assert(!sql.includes(search));assert(!/password|credit_balance|s.note|membership_no/.test(sql));
});
test('own request and credit SQL retains exact person/current membership even on ID lookups',async()=>{
  const calls=[],repo=createLibraryUserRepository({query:async(sql,p)=>{calls.push({sql,p});return[[{total:0}],[]];}});
  for(const resource of ['requests','credits'])for(const libraryId of [null,1]){
    await repo.list(resource,10,libraryId,{page:1,pageSize:20,id:4});const {sql,p}=calls.at(-1);
    assert.equal(p.personId,10);assert.equal(p.libraryId,libraryId);assert.equal(p.id,4);assert.match(sql,/u.person_id=@personId/);assert.match(sql,/id=@id/);assert(!/password|r.note/.test(sql));
    if(resource==='requests'){assert.match(sql,/u.luid=r.luid/);assert.match(sql,/um.luid=u.luid AND um.library_id=vl.library_id/);}
    else assert.match(sql,/um.llid AS id,um.library_id,l.library_name,um.membership_no,um.credit_balance/);
  }
});
for(const rows of [[],[...statuses,{status_id:99,status_name:'APPROVED'}]])test('missing/ambiguous Approved status prevents any service-data query',async()=>{
  let count=0;const repo=createLibraryUserRepository({query:async(sql)=>{count++;assert.equal(sql,'SELECT status_id,status_name FROM dbo.Statuses;');return[rows];}});
  await assert.rejects(repo.list('services',10,null,{page:1,pageSize:20}),(error)=>error.status===409);assert.equal(count,1);
});
test('dashboard uses the same scoped sources, keeps unknown balances and sessions unknown, and never totals accounts',async()=>{
  const repo=createLibraryUserRepository({inspect:async()=>metadata,query:async(sql,p)=>{
    if(sql==='SELECT status_id,status_name FROM dbo.Statuses;')return[statuses];
    assert.equal(p.personId,10);assert.equal(p.libraryId,2);assert.equal(p.approvedStatusId,91);for(const source of [SERVICES,REQUESTS,CREDITS])assert(sql.includes(source));assert(!/SUM\([^)]*credit_balance|FROM dbo.Online_sessions|FROM dbo.Transactions/.test(sql));
    return[[{available_services:2}],[{total_requests:3,pending_requests:1,approved_requests:1}],[{registered_libraries:1}],[{id:2,membership_no:'MEM002',credit_balance:null}],[]];
  }});
  const result=await repo.dashboard(10,2);assert.equal(result.counts.available_services,2);assert.equal(result.counts.available_sessions,null);assert.equal(result.balances[0].credit_balance,null);assert.equal(result.sessionAvailability.available,false);
});
for(const resource of ['sessions','joined-sessions','transactions'])for(const scenario of ['reviewed missing relationships','metadata failure','unreviewed new relationship'])test(`${resource} fails closed for ${scenario} without selecting application records`,async()=>{
  let count=0;const repo=createLibraryUserRepository({query:async()=>assert.fail('Unlinked sessions or personal transactions must not be queried'),inspect:async()=>{count++;if(scenario==='metadata failure')throw new Error('private failure');return scenario==='unreviewed new relationship'?{...metadata,foreignKeys:[...metadata.foreignKeys,{source_table:'Online_sessions',source_column:'request_id',target_table:'Service_requests',target_column:'request_id'}]}:metadata;}});
  const result=await repo.list(resource,10,null,{page:1,pageSize:20,id:99});assert.equal(count,1);assert.equal(result.available,false);assert.deepEqual(result.rows,[]);assert.equal(result.total,null);assert(result.reason);assert(!JSON.stringify(result).includes('join_link'));
});
