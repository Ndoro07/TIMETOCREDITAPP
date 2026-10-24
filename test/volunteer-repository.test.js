const {test}=require('node:test');
const assert=require('node:assert/strict');
const contract=require('../backend/database/admin-schema.json');
const {createVolunteerRepository,SERVICES,REQUESTS,CREDITS}=require('../backend/volunteer/repository');
const metadata={context:{database_name:'TIMETOCREDITDB',can_view_definition:1},columns:contract.columns,foreignKeys:contract.foreignKeys};
test('Volunteer lists and details retain ownership and optional library predicates in SQL',async()=>{
  const calls=[],repo=createVolunteerRepository({query:async(sql,parameters)=>{calls.push({sql,parameters});return[[{total:0}],[]];},inspect:async()=>metadata});
  for(const resource of ['services','requests','credits'])for(const libraryId of [null,2]){
    const search="'; DELETE FROM Persons; --";
    await repo.list(resource,11,libraryId,{search,page:2,pageSize:20,id:99,status:resource==='credits'?undefined:'Pending'});
    const {sql,parameters}=calls.at(-1);
    assert.equal(parameters.personId,11);assert.equal(parameters.libraryId,libraryId);assert.equal(parameters.id,99);assert.equal(parameters.offset,20);assert.equal(parameters.search,search);
    assert.match(sql,/v.person_id=@personId AND \(@libraryId IS NULL OR m.library_id=@libraryId\)/);
    assert.match(sql,/id=@id/);assert.match(sql,/OFFSET @offset/);assert(!sql.includes(search));assert(!/password/i.test(sql));
    if(resource==='requests'){
      assert.match(sql,/EXISTS\(SELECT 1 FROM dbo.Libraryusers_libraries um WHERE um.luid=r.luid AND um.library_id=m.library_id \/\*active:um\*\/\)/);
      assert.match(sql,/service_status.status_name/);assert.match(sql,/AS can_decide/);
    }
    if(resource==='credits')assert.match(sql,/m.vlid AS id,m.library_id,l.library_name,m.membership_no,m.credit_balance/);
  }
});
test('dashboard counts/balances/recent rows reuse owned sources and never combine membership balances',async()=>{
  const repo=createVolunteerRepository({query:async(sql,p)=>{
    assert.deepEqual(p,{personId:11,libraryId:2});
    for(const source of [SERVICES,REQUESTS,CREDITS])assert(sql.includes(source));
    assert(!/SUM\([^)]*credit_balance/i.test(sql));assert(!/Online_sessions|FROM dbo.Transactions/.test(sql));
    return[[{total_services:3}],[{requests_received:2}],[{registered_libraries:1}],[{id:3,library_name:'Two',credit_balance:null}],[]];
  }});
  const result=await repo.dashboard(11,2);assert.equal(result.counts.total_services,3);assert.equal(result.balances[0].credit_balance,null);assert.equal(result.scope,'selected-library');
});
for(const resource of ['sessions','session-scheduling','transactions'])for(const scenario of ['reviewed metadata','unavailable metadata','new unreviewed relationship'])test(`${resource} fails closed with ${scenario} and never selects sensitive application rows`,async()=>{
  let inspections=0;
  const repo=createVolunteerRepository({query:async()=>assert.fail('Unlinked session or personal transaction data must never be selected'),inspect:async()=>{
    inspections++;if(scenario==='unavailable metadata')throw new Error('private failure');
    if(scenario==='new unreviewed relationship')return{...metadata,foreignKeys:[...metadata.foreignKeys,{source_table:'Online_sessions',source_column:'request_id',target_table:'Service_requests',target_column:'request_id'}]};
    return metadata;
  }});
  const result=await repo.list(resource,11,null,{page:1,pageSize:20,id:99});assert.equal(inspections,1);assert.equal(result.available,false);assert.deepEqual(result.rows,[]);assert.equal(result.total,null);assert(result.reason);
});
test('verified transaction metadata links a request and Librarian, not a Volunteer credit account',()=>{
  const links=contract.foreignKeys.filter((fk)=>fk.source_table==='Transactions');
  assert(links.some((fk)=>fk.target_table==='Service_requests'));assert(links.some((fk)=>fk.target_table==='Operators'));
  assert(!links.some((fk)=>['Volunteers_libraries','Libraryusers_libraries','Volunteers'].includes(fk.target_table)));
});
