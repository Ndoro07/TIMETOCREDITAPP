const {stageContract,stagePolicy}=require('../backend/database/stages');
const {activeMembership}=require('../backend/database/stages');
const bcrypt = require('bcryptjs');
const {AccessError}=require('../backend/auth/authorization');
const contract = require('../backend/database/admin-schema.json');
const KEYS = Object.fromEntries(contract.primaryKeys.map((key)=>[key.table_name,key.column_name]));
const PASSWORD = 'OriginalPassword123';
function makeWriteStore() {
  const schemaStage=process.env.TEST_SCHEMA_STAGE||'baseline-v1';
  const approved=stageContract(schemaStage);
  let state=Object.fromEntries(Object.keys(KEYS).map((name)=>[name,[]]));
  const person=(id,role,name)=>({person_id:id,first_name:name,last_name:'Example',username:name.toLowerCase(),email:`${name.toLowerCase()}@example.invalid`,phone:'0123456789',location_id:1,street:'Main',role,password:bcrypt.hashSync(PASSWORD,4)});
  state.Persons=[person(5,'Admin','Alex'),person(6,'Admin','Otheradmin'),person(10,'Library User','Shared'),person(11,'Volunteer','Tutor'),person(12,'Operator','Librarian'),person(13,'Library User','Existing'),person(14,'Volunteer','Newvolunteer')];
  state.Itadmins=[{itadmin_id:5,person_id:5,library_id:1},{itadmin_id:6,person_id:6,library_id:2}];
  state.Cities=[{city_id:1,city_name:'Home City'},{city_id:2,city_name:'Unused City'}];
  state.Locations=[{location_id:1,city_id:1,location_name:'Central'},{location_id:2,city_id:2,location_name:'Unreferenced'}];
  state.Libraries=[{library_id:1,library_name:'Library One',email:'one@example.invalid',contact_no:'0123456789',street:'Main',location_id:1},{library_id:2,library_name:'Library Two',location_id:1}];
  state.Library_users=[{luid:10,person_id:10},{luid:13,person_id:13}];
  state.Volunteers=[{volunteer_id:11,person_id:11},{volunteer_id:14,person_id:14}];
  state.Operators=[{operator_id:12,person_id:12,library_id:1}];
  state.Libraryusers_libraries=[{llid:1,luid:10,library_id:1,membership_no:'MEM001',credit_balance:0},{llid:2,luid:10,library_id:2,membership_no:'MEM002',credit_balance:8},{llid:3,luid:13,library_id:2,membership_no:'MEM003',credit_balance:0}];
  state.Volunteers_libraries=[{vlid:1,volunteer_id:11,library_id:1,membership_no:'MEM004',credit_balance:0},{vlid:2,volunteer_id:14,library_id:2,membership_no:'MEM005',credit_balance:0}];
  state.Service_categories=[{category_id:1,category_name:'Tutoring',description:'Learning'},{category_id:2,category_name:'Unused',description:null}];
  state.Services=[{service_id:1,vlid:1,category_id:1,service_name:'Mathematics',status_id:4,time_credit:2}];
  state.Statuses=[{status_id:4,status_name:'Approved'}];
  state.Service_requests=[{request_id:1,service_id:1,luid:10,status_id:4}];
  state.Transactions=[{transaction_id:1,request_id:1,operator_id:12,credit_amount:2,ttid:1,status_id:4}];
  if(schemaStage==='desktop-bridge-v1'){state.Sessions_meetings=[];state.Timeslots=[];}
  let chain=Promise.resolve();
  let failTable=null;
  const events=[];
  const store={
    get state(){return state;}, events, stage:schemaStage,
    failInsert(table){failTable=table;},
    async transaction(work){
      let release;const previous=chain;chain=new Promise((resolve)=>{release=resolve;});await previous;
      const draft=structuredClone(state);events.push('begin');
      const tx={stage:store.stage,
        async select(table,where={},insensitive=false){return structuredClone(draft[table].filter((row)=>Object.entries(where).every(([key,value])=>insensitive&&typeof value==='string'?String(row[key]).trim().toLowerCase()===value.trim().toLowerCase():(row[key]??row[key.toLowerCase()])===value)));},
        async insert(table,values){if(failTable===table)throw new Error('Injected insert failure');const key=KEYS[table];const id=Math.max(0,...draft[table].map((row)=>row[key]))+1;draft[table].push({...((store.stage==='session-mvp-v1' && ['Libraryusers_libraries','Volunteers_libraries'].includes(table))?{revoked_at_utc:null,revoked_by_person_id:null,revocation_reason:null}:{}),...values,[key]:id});return id;},
        async update(table,id,values){const row=draft[table].find((row)=>row[KEYS[table]]===id);Object.assign(row,values);},
        async decideService(id,libraryId,pendingStatusId,targetStatusId){
          const row=draft.Services.find((s)=>s.service_id===id && s.status_id===pendingStatusId && draft.Volunteers_libraries.some((m)=>m.vlid===s.vlid && m.library_id===libraryId && activeMembership(m,store.stage)));
          if(!row)throw new AccessError('The service changed before your decision.',409);
          row.status_id=targetStatusId;
          if(failTable==='service-decision')throw new Error('Injected decision failure');
        },
        async offerService(personId,membershipId,values){
          const membership=draft.Volunteers_libraries.find((m)=>m.vlid===membershipId && activeMembership(m,store.stage) && draft.Volunteers.some((v)=>v.volunteer_id===m.volunteer_id && v.person_id===personId));
          if(!membership)throw new AccessError('Your membership changed.',409);
          const id=await tx.insert('Services',{...values,vlid:membershipId});
          if(failTable==='offer-after-insert')throw new Error('Injected offering failure');
          return id;
        },
        async decideRequest(requestId,personId,libraryId,pendingStatusId,approvedStatusId,targetStatusId){
          const request=draft.Service_requests.find((r)=>r.request_id===requestId && r.status_id===pendingStatusId);
          const service=draft.Services.find((s)=>s.service_id===request?.service_id && s.status_id===approvedStatusId);
          const member=draft.Volunteers_libraries.find((m)=>m.vlid===service?.vlid && m.library_id===libraryId && activeMembership(m,store.stage) && draft.Volunteers.some((v)=>v.volunteer_id===m.volunteer_id && v.person_id===personId));
          if(!request || !service || !member || draft.Libraryusers_libraries.filter((m)=>m.luid===request.luid && m.library_id===libraryId && activeMembership(m,store.stage)).length!==1)throw new AccessError('Request eligibility or status changed.',409);
          request.status_id=targetStatusId;
          if(failTable==='request-decision')throw new Error('Injected request decision failure');
        },
        async createServiceRequest(personId,serviceId,membershipId,values){
          const membership=draft.Libraryusers_libraries.find((m)=>m.llid===membershipId && activeMembership(m,store.stage) && draft.Library_users.some((u)=>u.luid===m.luid && u.person_id===personId));
          const service=draft.Services.find((s)=>s.service_id===serviceId && s.status_id===values.approvedStatusId);
          const offeredAt=draft.Volunteers_libraries.find((m)=>m.vlid===service?.vlid && activeMembership(m,store.stage));
          if(!membership || !service || membership.library_id!==offeredAt?.library_id || draft.Libraryusers_libraries.filter((m)=>m.luid===membership.luid && m.library_id===offeredAt.library_id && activeMembership(m,store.stage)).length!==1 || draft.Service_requests.some((r)=>r.service_id===serviceId && r.luid===membership.luid && [values.pendingStatusId,values.approvedStatusId].includes(r.status_id)))throw new AccessError('Service eligibility, membership or an existing request changed.',409);
          const id=await tx.insert('Service_requests',{service_id:serviceId,luid:membership.luid,request_reason:values.request_reason,request_date:values.request_date,status_id:values.pendingStatusId,note:null});
          if(failTable==='request-after-insert')throw new Error('Injected request creation failure');
          return id;
        },
        async remove(table,id){draft[table]=draft[table].filter((row)=>row[KEYS[table]]!==id);},
        async referenced(table,id){return stageContract(store.stage).foreignKeys.filter((fk)=>fk.target_table===table).some((fk)=>draft[fk.source_table].some((row)=>row[fk.source_column]===id));},
        async userRequestsAtLibrary(luid,libraryId){
          const local=draft.Service_requests.some(r=>{if(r.luid!==luid)return false;const service=draft.Services.find(s=>s.service_id===r.service_id);const member=draft.Volunteers_libraries.find(v=>v.vlid===service?.vlid);return !member?.library_id||member.library_id===libraryId;});
          if(local||!stagePolicy(store.stage).bridgeHistory)return local;
          return (draft.Sessions_meetings||[]).some(sm=>{
            const request=draft.Service_requests.find(r=>r.request_id===sm.request_id&&r.luid===luid);if(!request)return false;
            const service=draft.Services.find(s=>s.service_id===sm.service_id),member=draft.Volunteers_libraries.find(v=>v.vlid===service?.vlid);
            return !member?.library_id||member.library_id===libraryId;
          });
        },
      };
      try{const result=await work(tx);state=draft;events.push('commit');return result;}catch(error){events.push('rollback');throw error;}finally{release();}
    },
  };
  return store;
}
module.exports={makeWriteStore,PASSWORD,KEYS};
