const {test}=require('node:test'),assert=require('node:assert/strict');
const {resolveStatus,STATUS_IDS,requestLabelSql,sessionLabelSql}=require('../backend/auth/statuses');
const {makeSessionAppFixture}=require('../fixtures/session-app');
const {makeVolunteerAppFixture}=require('../fixtures/volunteer-app');
const {makeLibraryUserAppFixture}=require('../fixtures/library-user-app');
const statuses=[{status_id:1,status_name:'Scheduled'},{status_id:2,status_name:'Live'},{status_id:3,status_name:'Awaiting Response'},{status_id:4,status_name:'Approved'},{status_id:5,status_name:'Rejected'},{status_id:6,status_name:'Online Session Completed'},{status_id:7,status_name:'Online Session Cancelled'},{status_id:8,status_name:'Credits Processed'}];
test('all eight reference IDs are immutable; long workflow labels retain the same IDs',()=>{
 for(const [name,id]of Object.entries(STATUS_IDS)){assert.equal(resolveStatus(statuses,name),id);const moved=structuredClone(statuses);moved.find(r=>r.status_id===id).status_id=99;assert.throws(()=>resolveStatus(moved,name),e=>e.status===409);}
 assert.equal(resolveStatus([{status_id:3,status_name:'Awaiting Response from Volunteer'}],'pending'),3);assert.equal(resolveStatus([{status_id:4,status_name:'Approved, Awaiting Scheduled Session'}],'approved'),4);
});
test('real eligibility/session CTEs honor request Approved 4 and session Scheduled 1, with contextual labels',async()=>{
 const f=makeSessionAppFixture();f.store.state.Statuses=statuses;
 const result=await f.sessionRepository.list({role:'Library User',personId:10,libraryId:1},{page:1,pageSize:20,id:1});assert.equal(result.rows[0].status_id,1);assert.equal(result.rows[0].status_name,'Scheduled');assert.equal(result.rows[0].join_available,true);
 for(const [id,label]of [[2,'Live'],[6,'Online Session Completed'],[7,'Online Session Cancelled'],[8,'Credits Processed']]){
  f.store.state.Online_sessions.find(s=>s.session_id===1).status_id=id;const row=(await f.sessionRepository.list({role:'Library User',personId:10,libraryId:1},{page:1,pageSize:20,id:1})).rows[0];assert.equal(row.status_name,label);assert.equal(row.join_available,id===2);
 }
 f.store.state.Service_requests.find(r=>r.request_id===1).status_id=3;assert.equal((await f.sessionRepository.list({role:'Library User',personId:10,libraryId:1},{page:1,pageSize:20,id:1})).rows.length,0);
 assert.match(requestLabelSql('r'),/WHEN 3 THEN 'Awaiting Response from Volunteer'/);assert.match(sessionLabelSql('s'),/WHEN 6 THEN 'Online Session Completed'/);
});
test('new request is 3; approved/rejected decisions use 4/5 without financial side effects',async()=>{
 const learner=makeLibraryUserAppFixture();learner.store.state.Statuses=statuses;const request=await learner.libraryUserService.requestService({personId:10,libraryId:1},{service_id:9,request_reason:'Fixed ID test'});assert.equal(learner.store.state.Service_requests.find(r=>r.request_id===request.id).status_id,3);
 const volunteer=makeVolunteerAppFixture();volunteer.store.state.Statuses=statuses;const before=structuredClone(volunteer.store.state);
 await volunteer.volunteerService.decideRequest({personId:11,libraryId:1},3,'approve',{});await volunteer.volunteerService.decideRequest({personId:11,libraryId:2},5,'reject',{});
 assert.equal(volunteer.store.state.Service_requests.find(r=>r.request_id===3).status_id,4);assert.equal(volunteer.store.state.Service_requests.find(r=>r.request_id===5).status_id,5);
 for(const table of ['Transactions','Libraryusers_libraries','Volunteers_libraries'])assert.deepEqual(volunteer.store.state[table],before[table]);
});
