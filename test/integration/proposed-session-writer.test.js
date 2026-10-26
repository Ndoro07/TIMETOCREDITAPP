// These tests never contact SQL unless the separate, strongly guarded opt-in is set.
const {test}=require('node:test'),assert=require('node:assert/strict');
const {CONFIRM,inCopyTransaction,assertCandidate}=require('../../scripts/session-writer-copy');
const {artifacts}=require('../../scripts/prepare-session-writer');
const {SCHEMA_QUERY}=require('../../backend/database/schema');
const {detectStage}=require('../../backend/database/stages');
const {source}=require('../../backend/sessions/proposed-contract');
const {scheduleInTransaction}=require('../../backend/sessions/proposed-writer');
const enabled=process.env.PHASE7_WRITER_COPY_TESTS===CONFIRM;
async function fingerprints(tx){
 const result={};
 for(const table of [...new Set(source.columns.map(c=>c.table_name))]){
  const columns=source.columns.filter(c=>c.table_name===table).map(c=>'['+c.column_name+']').join(',');
  const pk=source.indexes.find(i=>i.table_name===table&&i.is_primary_key).column_name;
  const [rows]=await tx.query(`SELECT COUNT_BIG(*) AS row_count,HASHBYTES('SHA2_256',CONVERT(nvarchar(max),(SELECT ${columns} FROM [dbo].[${table}] ORDER BY [${pk}] FOR JSON PATH,INCLUDE_NULL_VALUES))) AS digest FROM [dbo].[${table}];`);
  result[table]={count:String(rows[0].row_count),digest:rows[0].digest.toString('hex')};
 }
 return result;
}
async function expansion(tx,sql,transaction){
 await tx.query("EXEC sys.sp_set_session_context @key=N'P7_MIGRATION_APPROVAL',@value=N'participants-session-writer-proposal-v1-reviewed';");
 await new sql.Request(transaction).batch(artifacts()['001-up.sql']);
 assertCandidate(await tx.query(SCHEMA_QUERY));
}
test('native desktop expansion/empty down preserves every original table fingerprint',{skip:!enabled,timeout:180000},()=>inCopyTransaction(async(tx,sql,transaction)=>{
 const before=await fingerprints(tx);await expansion(tx,sql,transaction);assert.deepEqual(await fingerprints(tx),before);
 await new sql.Request(transaction).batch(artifacts()['001-down-empty-only.sql']);
 assert.equal(detectStage(await tx.query(SCHEMA_QUERY)),'desktop-bridge-v1');assert.deepEqual(await fingerprints(tx),before);
},{expected:'source'}));
async function seed(tx){
 async function insert(text,p={}){return (await tx.query(text,p))[0][0].id;}
 const library=await insert('INSERT dbo.Libraries OUTPUT INSERTED.library_id AS id DEFAULT VALUES;');
 const owner=await insert("INSERT dbo.Persons(role,first_name,last_name) OUTPUT INSERTED.person_id AS id VALUES('Volunteer','COPY TEST','OWNER');");
 const volunteer=await insert('INSERT dbo.Volunteers(person_id) OUTPUT INSERTED.volunteer_id AS id VALUES(@owner);',{owner});
 const vlid=await insert('INSERT dbo.Volunteers_libraries(volunteer_id,library_id,credit_balance) OUTPUT INSERTED.vlid AS id VALUES(@volunteer,@library,0);',{volunteer,library});
 const user=await insert("INSERT dbo.Persons(role,first_name,last_name) OUTPUT INSERTED.person_id AS id VALUES('Library User','COPY TEST','LEARNER');");
 const luid=await insert('INSERT dbo.Library_users(person_id) OUTPUT INSERTED.luid AS id VALUES(@user);',{user});
 await tx.query('INSERT dbo.Libraryusers_libraries(luid,library_id,credit_balance) VALUES(@luid,@library,0);',{luid,library});
 const statuses={};for(const name of ['Approved','Scheduled']){
  const [rows]=await tx.query('SELECT status_id FROM dbo.Statuses WHERE LOWER(LTRIM(RTRIM(status_name)))=LOWER(@name);',{name});
  if(rows.length>1)throw Error('Ambiguous restored-copy status: resolve only in a fresh disposable copy');
  statuses[name]=rows.length?rows[0].status_id:await insert('INSERT dbo.Statuses(status_name) OUTPUT INSERTED.status_id AS id VALUES(@name);',{name});
 }
 const service=await insert("INSERT dbo.Services(service_name,vlid,status_id,note) OUTPUT INSERTED.service_id AS id VALUES('COPY TEST ONLY',@vlid,@status,NULL);",{vlid,status:statuses.Approved});
 const ids=[];for(let i=0;i<2;i++)ids.push(await insert('INSERT dbo.Service_requests(service_id,luid,status_id,note) OUTPUT INSERTED.request_id AS id VALUES(@service,@luid,@status,NULL);',{service,luid,status:statuses.Approved}));
 const start=await insert("INSERT dbo.Timeslots(timeslot) OUTPUT INSERTED.slot_id AS id VALUES('10:00');");
 const end=await insert("INSERT dbo.Timeslots(timeslot) OUTPUT INSERTED.slot_id AS id VALUES('11:00');");
 return {context:{personId:owner,role:'Volunteer',libraryId:library},body:{library_id:library,service_id:service,request_ids:ids,session_title:'COPY TEST ONLY',session_date:'2099-01-01',start_slot_id:start,end_slot_id:end,platform:'Teams',join_link:'https://meet.example.com/copy-test',note:null}};
}
test('native writer identity, two links, durable replay and conflicting retry; down refuses evidence',{skip:!enabled,timeout:180000},()=>inCopyTransaction(async(tx,sql,transaction)=>{
 await expansion(tx,sql,transaction);const {context,body}=await seed(tx),key='13769050-e69b-4b62-bc72-4fd362e7ad86';
 const created=await scheduleInTransaction(tx,context,body,key);assert.equal(created.created,true);
 const [links]=await tx.query('SELECT * FROM dbo.Session_participants WHERE session_id=@id;',{id:created.session.session_id});assert.equal(links.length,2);
 assert.deepEqual(links.map(l=>l.REQUEST_ID??l.request_id).sort((a,b)=>a-b),[...body.request_ids].sort((a,b)=>a-b));
 const replay=await scheduleInTransaction(tx,context,body,key);assert.equal(replay.replayed,true);assert.equal(replay.session.session_id,created.session.session_id);
 await assert.rejects(scheduleInTransaction(tx,context,{...body,session_title:'Changed'},key),e=>e.status===409);
 await assert.rejects(scheduleInTransaction(tx,context,body,'23769050-e69b-4b62-bc72-4fd362e7ad86'),e=>e.status===409);
 await assert.rejects(new sql.Request(transaction).batch(artifacts()['001-down-empty-only.sql']));
},{expected:'source'}));
test('native injected failure after identity rolls expansion and inserts back to desktop source',{skip:!enabled,timeout:180000},async()=>{
 await assert.rejects(inCopyTransaction(async(tx,sql,transaction)=>{
  await expansion(tx,sql,transaction);const {context,body}=await seed(tx);
  const failing={query:(text,p)=>{if(text.startsWith('INSERT dbo.Session_schedules'))throw Error('Injected native rehearsal failure');return tx.query(text,p);}};
  await scheduleInTransaction(failing,context,body,'13769050-e69b-4b62-bc72-4fd362e7ad86');
 },{expected:'source'}),/Injected native rehearsal failure/);
 await inCopyTransaction(async(tx)=>assert.equal(detectStage(await tx.query(SCHEMA_QUERY)),'desktop-bridge-v1'),{expected:'source'});
});
// This final test intentionally commits ONLY on the separately marked disposable instance.
// It leaves managed evidence behind; restore/recreate the copy before rerunning this file.
const persistent=enabled&&process.env.PHASE7_WRITER_CONCURRENCY==='I_APPROVE_PERSISTENT_COPY_REHEARSAL';
test('native independent-connection same-key, conflicting-payload, duplicate-request and owner-overlap races',{skip:!persistent,timeout:240000},async()=>{
 const {rehearseSchedule}=require('../../scripts/session-writer-copy');const {randomUUID}=require('node:crypto');
 await inCopyTransaction(expansion,{expected:'source',commit:true});
 for(const mode of ['same-key','changed-payload','same-request','owner-overlap']){
  const {context,body}=await inCopyTransaction(seed,{commit:true});const firstKey=randomUUID(),secondKey=mode==='same-key'||mode==='changed-payload'?firstKey:randomUUID();
  const firstBody=mode==='owner-overlap'?{...body,request_ids:[body.request_ids[0]]}:body;
  const secondBody=mode==='owner-overlap'?{...body,request_ids:[body.request_ids[1]]}:mode==='changed-payload'?{...body,session_title:'Different payload'}:body;
  const results=await Promise.allSettled([rehearseSchedule(context,firstBody,firstKey,{commit:true}),rehearseSchedule(context,secondBody,secondKey,{commit:true})]);
  const successes=results.filter(r=>r.status==='fulfilled');
  assert.equal(successes.length,mode==='same-key'?2:1,mode);
  if(mode==='same-key'){assert.equal(successes[0].value.session.session_id,successes[1].value.session.session_id);assert.equal(successes.filter(r=>r.value.created).length,1);}
  else assert.equal(results.find(r=>r.status==='rejected').reason.status,409);
  await inCopyTransaction(async tx=>{
   const [counts]=await tx.query('SELECT COUNT(*) AS count FROM dbo.Session_schedules WHERE created_by_person_id=@personId;',{personId:context.personId});assert.equal(counts[0].count,1,mode);
   const [links]=await tx.query(`SELECT b.participant_id FROM dbo.Session_request_bindings b JOIN dbo.Session_schedules ss ON ss.session_id=b.session_id WHERE ss.created_by_person_id=@personId;`,{personId:context.personId});assert.equal(links.length,mode==='owner-overlap'?1:2,mode);
  });
 }
});
