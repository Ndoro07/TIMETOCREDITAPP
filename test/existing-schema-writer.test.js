'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {createInReviewedSchema}=require('../backend/sessions/existing-schema-writer');
const {stageRecordsets}=require('../fixtures/schema-stages');
const {plan}=require('../fixtures/session-app');
const {SCHEMA_QUERY}=require('../backend/database/schema');
const context={personId:11,role:'Volunteer',libraryId:1};

function mock({stage='desktop-participants-v1',overlap=[],failBridge=false}={}){
  const state={sessions:[],links:[],events:[],sql:[]};
  const driver={
    ISOLATION_LEVEL:{SERIALIZABLE:4},MAX:4000,Int:'int',NVarChar:()=> 'nvarchar',
    Transaction:class {
      constructor(){this.callbacks={};}
      on(name,callback){this.callbacks[name]=callback;}
      async begin(level){assert.equal(level,4);this.snapshot={sessions:structuredClone(state.sessions),links:structuredClone(state.links)};state.events.push('begin');}
      async commit(){state.events.push('commit');}
      async rollback(){state.sessions=this.snapshot.sessions;state.links=this.snapshot.links;state.events.push('rollback');this.callbacks.rollback?.();}
    },
    Request:class {
      constructor(_tx){this.p={};}
      input(name,_type,value){this.p[name]=value;return this;}
      async query(query){
        state.sql.push(query);
        const result=rows=>({recordset:rows,recordsets:[rows]});
        if(query.includes('sp_getapplock'))return result([{result:0}]);
        if(query===SCHEMA_QUERY)return {recordsets:stageRecordsets(stage)};
        if(query.startsWith('SELECT status_id,status_name FROM dbo.Statuses'))return result([{status_id:1,status_name:'Scheduled'},{status_id:4,status_name:'Approved'}]);
        if(query.startsWith('SELECT slot_id,timeslot FROM dbo.Timeslots'))return result([{slot_id:1,timeslot:'10:00'},{slot_id:3,timeslot:'12:00'}]);
        if(query.startsWith('WITH candidates AS'))return result([{request_id:21,luid:10,service_id:1,library_id:1},{request_id:22,luid:16,service_id:1,library_id:1}]);
        if(query.includes('FROM dbo.Session_participants WITH (UPDLOCK,HOLDLOCK) WHERE REQUEST_ID IN'))
          return result(state.links.filter(link=>[this.p.request0,this.p.request1].includes(link.REQUEST_ID)));
        if(query.startsWith('WITH selected_requests AS'))return result(overlap);
        if(query.startsWith('SELECT CONVERT(nvarchar(max)')){
          const value=this.p.value;
          const encoded=/[^\u0000-\u00ff]/.test(value)?'?':value;
          return result([{roundtrip:encoded,bytes:Buffer.byteLength(encoded,'latin1')}]);
        }
        if(query.startsWith('INSERT dbo.Online_sessions')){
          const session={...this.p,session_id:9};state.sessions.push(session);
          return result([{session_id:9}]);
        }
        if(query.startsWith('INSERT dbo.Session_participants')){
          if(failBridge&&state.links.length===1)throw Object.assign(new Error('Injected insert failure'),{number:547});
          state.links.push({SESSION_ID:this.p.sessionId,REQUEST_ID:this.p.requestId});
          return result([]);
        }
        if(query.startsWith('SELECT * FROM dbo.Online_sessions'))return result(state.sessions.filter(s=>s.session_id===this.p.sessionId));
        if(query.startsWith('SELECT REQUEST_ID FROM dbo.Session_participants'))return result(state.links.filter(l=>l.SESSION_ID===this.p.sessionId));
        throw Error('Unexpected SQL in test: '+query.slice(0,100));
      }
    },
  };
  return {state,connect:async action=>action({},driver)};
}
test('existing reviewed schema saves one group session and its two participant links',async()=>{
  const fixture=mock(),key=randomUUID();
  const output=await createInReviewedSchema({connect:fixture.connect},context,plan(),key);
  assert.equal(output.created,true);assert.equal(output.linked_requests,2);assert.equal(fixture.state.sessions.length,1);
  assert.deepEqual(fixture.state.links.map(l=>l.REQUEST_ID),[21,22]);
  assert.equal(fixture.state.events.at(-1),'commit');
  assert(!fixture.state.sql.some(sql=>/\b(ALTER TABLE|CREATE TABLE|DROP TABLE|Transactions|credit_balance)\b/i.test(sql)));
  const retry=await createInReviewedSchema({connect:fixture.connect},context,plan({request_ids:[22,21]}),key);
  assert.equal(retry.replayed,true);assert.equal(fixture.state.sessions.length,1);
  assert.equal(fixture.state.links.length,2);
});
test('partial participant insertion rolls back the whole SQL transaction',async()=>{
  const fixture=mock({failBridge:true});
  await assert.rejects(createInReviewedSchema({connect:fixture.connect},context,plan(),randomUUID()),{status:409});
  assert.deepEqual(fixture.state.sessions,[]);assert.deepEqual(fixture.state.links,[]);
  assert.equal(fixture.state.events.at(-1),'rollback');
});
test('reviewed schema drift denies session insert',async()=>{
  const fixture=mock({stage:'desktop-bridge-v1'});
  await assert.rejects(createInReviewedSchema({connect:fixture.connect},context,plan(),randomUUID()));
  assert.equal(fixture.state.events.at(-1),'rollback');
  assert.equal(fixture.state.sessions.length,0);
});
test('overlapping linked volunteer or learner session is blocked',async()=>{
  const fixture=mock({overlap:[{session_id:8,session_date:'2030-01-03',start_time:'11:00',end_time:'12:00'}]});
  await assert.rejects(createInReviewedSchema({connect:fixture.connect},context,plan(),randomUUID()),{status:409});
  assert.equal(fixture.state.sessions.length,0);
});
test('unrepresentable characters refuse INSERT without partial writes',async()=>{
  const fixture=mock();
  await assert.rejects(createInReviewedSchema({connect:fixture.connect},context,plan({note:'🤖'}),randomUUID()),{status:400});
  assert.equal(fixture.state.events.at(-1),'rollback');
  assert.equal(fixture.state.sessions.length,0);
});
test('invalid Volunteer identity and operation key refuse opening SQL connection',async()=>{
  let connected=false;const connect=async()=>{connected=true;};
  await assert.rejects(createInReviewedSchema({connect},{...context,role:'Library User'},plan(),randomUUID()),{status:403});
  await assert.rejects(createInReviewedSchema({connect},context,plan(),'invalid-key'),{status:400});
  assert.equal(connected,false);
});
