const {test}=require('node:test');
const assert=require('node:assert/strict');
const {withConnection}=require('../../backend/database/connection');
const {CONFIRM,beginRehearsal,stageInTransaction,applyArtifact,originalFingerprints}=require('../../scripts/sql-copy-support');
const enabled=process.env.PHASE7_SQL_COPY_TESTS===CONFIRM;

test('native SQL Server restored-copy up/down, preservation, constraint and rollback rehearsal', {skip:!enabled,timeout:180000},async()=>{
 await withConnection(async(pool,sql)=>{
  let tx,rolledBack=false;
  try{
   tx=await beginRehearsal(pool,sql);
   tx.on('rollback',()=>{rolledBack=true;});
   assert.equal(await stageInTransaction(tx,sql),'baseline-v1');
   const before=await originalFingerprints(tx,sql);
   await applyArtifact(tx,sql,'001-up.sql');
   assert.deepEqual(await originalFingerprints(tx,sql),before);
   // Typed native round-trip without persisting any application records.
   const typed=new sql.Request(tx);
   typed.input('stamp',sql.DateTimeOffset(0),new Date('2026-10-24T08:00:00Z'));
   typed.input('guid',sql.UniqueIdentifier,'13769050-e69b-4b62-bc72-4fd362e7ad86');
   typed.input('digest',sql.Binary(32),Buffer.alloc(32,7));
   const values=await typed.query('SELECT @stamp AS stamp,@guid AS guid,@digest AS digest;');
   assert.equal(new Date(values.recordset[0].stamp).toISOString(),'2026-10-24T08:00:00.000Z');
   assert.equal(values.recordset[0].guid.toLowerCase(),'13769050-e69b-4b62-bc72-4fd362e7ad86');
   assert.deepEqual(values.recordset[0].digest,Buffer.alloc(32,7));
   await applyArtifact(tx,sql,'001-down-empty-only.sql');
   assert.deepEqual(await originalFingerprints(tx,sql),before);
   await tx.rollback();rolledBack=true;
  }finally{if(tx&&!rolledBack)await tx.rollback().catch(()=>{});}
  // DDL was deliberately rolled back, not committed to the copy.
  tx=await beginRehearsal(pool,sql);rolledBack=false;
  try{assert.equal(await stageInTransaction(tx,sql),'baseline-v1');await applyArtifact(tx,sql,'001-up.sql');
   // Inject an error after DDL, exercising rollback of the expansion itself.
   await assert.rejects(new sql.Request(tx).query("THROW 51000,'Injected restored-copy failure.',1;"));
  }finally{await tx.rollback().catch(()=>{});}
  tx=await beginRehearsal(pool,sql);
  try{assert.equal(await stageInTransaction(tx,sql),'baseline-v1');}finally{await tx.rollback();}
 });
});

async function restoredCopyUp(work){
 return withConnection(async(pool,sql)=>{
  const tx=await beginRehearsal(pool,sql);
  try{await applyArtifact(tx,sql,'001-up.sql');await work(tx,sql);}finally{await tx.rollback().catch(()=>{});}
  const verify=await beginRehearsal(pool,sql);
  try{assert.equal(await stageInTransaction(verify,sql),'baseline-v1');}finally{await verify.rollback();}
 });
}
for(const[name,statement]of [
 ['partial provenance NULL bypass',"INSERT dbo.Service_requests(phase7_version) VALUES(1);"],
 ['partial membership revocation NULL bypass',"INSERT dbo.Libraryusers_libraries(revocation_reason) VALUES(N'Incomplete');"],
 ['partial managed session NULL bypass',"INSERT dbo.Online_sessions(phase7_version,session_title) VALUES(1,'Missing ownership');"],
])test('native CHECK rejects '+name,{skip:!enabled,timeout:60000},()=>restoredCopyUp(async(tx,sql)=>{
 await assert.rejects(new sql.Request(tx).query(statement),e=>e.number===547);
}));

test('native FKs reject a different-library Volunteer in the exact request agreement',{skip:!enabled,timeout:60000},()=>restoredCopyUp(async(tx,sql)=>{
 await assert.rejects(new sql.Request(tx).query(`
 DECLARE @library1 int,@library2 int,@volunteer int,@user int,@vlid int,@llid int,@service int,@request int,@person int;
 INSERT dbo.Libraries DEFAULT VALUES; SET @library1=SCOPE_IDENTITY();
 INSERT dbo.Libraries DEFAULT VALUES; SET @library2=SCOPE_IDENTITY();
 INSERT dbo.Persons DEFAULT VALUES; SET @person=SCOPE_IDENTITY();
 INSERT dbo.Volunteers DEFAULT VALUES; SET @volunteer=SCOPE_IDENTITY();
 INSERT dbo.Library_users DEFAULT VALUES; SET @user=SCOPE_IDENTITY();
 INSERT dbo.Volunteers_libraries(volunteer_id,library_id,credit_balance) VALUES(@volunteer,@library2,0); SET @vlid=SCOPE_IDENTITY();
 INSERT dbo.Libraryusers_libraries(luid,library_id,credit_balance) VALUES(@user,@library1,0); SET @llid=SCOPE_IDENTITY();
 INSERT dbo.Services(vlid) VALUES(@vlid); SET @service=SCOPE_IDENTITY();
 INSERT dbo.Service_requests(service_id,luid,phase7_version,created_at_utc) VALUES(@service,@user,1,SYSUTCDATETIME()); SET @request=SCOPE_IDENTITY();
 INSERT dbo.Request_session_agreements(request_id,service_id,library_id,requester_llid,volunteer_vlid,credit_amount,quoted_by_person_id,revision,phase7_version,terms_snapshot,policy_version,quoted_at_utc)
 VALUES(@request,@service,@library1,@llid,@vlid,2,@person,1,1,N'Synthetic restored-copy test only',1,SYSUTCDATETIME());`),e=>e.number===547);
}));

test('native empty-down refuses managed request provenance and retains schema until rollback',{skip:!enabled,timeout:60000},()=>restoredCopyUp(async(tx,sql)=>{
 await new sql.Request(tx).query('INSERT dbo.Service_requests(phase7_version,created_at_utc) VALUES(1,SYSUTCDATETIME());');
 await assert.rejects(applyArtifact(tx,sql,'001-down-empty-only.sql'),e=>e.number===51000);
}));

test('native schema guard rejects a disabled CHECK',{skip:!enabled,timeout:60000},()=>restoredCopyUp(async(tx,sql)=>{
 await new sql.Request(tx).query('ALTER TABLE dbo.Libraryusers_libraries NOCHECK CONSTRAINT CK_P7_Libraryusers_libraries_revocation;');
 await assert.rejects(stageInTransaction(tx,sql),e=>e.status===503);
}));

test('native participation XOR check rejects two absent membership subjects',{skip:!enabled,timeout:60000},()=>restoredCopyUp(async(tx,sql)=>{
 await assert.rejects(new sql.Request(tx).query(`DECLARE @session int;
 INSERT dbo.Online_sessions DEFAULT VALUES; SET @session=SCOPE_IDENTITY();
 INSERT dbo.Session_participations(session_id,added_at_utc) VALUES(@session,SYSUTCDATETIME());`),e=>e.number===547);
}));

test('native guard rejects a partially applied expansion before any application DML',{skip:!enabled,timeout:60000},async()=>{
 await withConnection(async(pool,sql)=>{
  const tx=await beginRehearsal(pool,sql);
  try{
   assert.equal(await stageInTransaction(tx,sql),'baseline-v1');
   await new sql.Request(tx).query('ALTER TABLE dbo.Service_requests ADD phase7_version tinyint NULL;');
   await assert.rejects(stageInTransaction(tx,sql),e=>e.status===503);
   await assert.rejects(applyArtifact(tx,sql,'001-up.sql'),e=>e.status===503);
  }finally{await tx.rollback().catch(()=>{});}
 });
});
