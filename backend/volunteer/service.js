const {AccessError}=require('../auth/authorization');
const {fields}=require('../admin/validation');
const {createSqlWriteStore}=require('../admin/write-store');
const {createProfileOperations}=require('../auth/profile-service');
const {serviceOffering}=require('./validation');

const notFound=()=>{throw new AccessError('Record not found in your registered memberships.',404);};
async function assertVolunteer(tx,context) {
  const people=await tx.select('Persons',{person_id:context.personId});
  const volunteers=await tx.select('Volunteers',{person_id:context.personId});
  const otherRoles=[];
  for(const table of ['Itadmins','Operators','Library_users']) otherRoles.push(...await tx.select(table,{person_id:context.personId}));
  if(people.length!==1 || people[0].role!=='Volunteer' || volunteers.length!==1 || otherRoles.length) throw new AccessError('Your Volunteer role assignment changed. Please sign in again.');
  const memberships=await tx.select('Volunteers_libraries',{volunteer_id:volunteers[0].volunteer_id});
  const valid=[];
  for(const membership of memberships) if((await tx.select('Libraries',{library_id:membership.library_id})).length===1) valid.push(membership);
  if(!valid.length || (context.libraryId && !valid.some((m)=>m.library_id===context.libraryId))) throw new AccessError('You do not have a valid membership at this library.');
  return {volunteerId:volunteers[0].volunteer_id,memberships:valid};
}
function resolveStatus(statuses,name) {
  const rows=statuses.filter((s)=>typeof s.status_name==='string' && s.status_name.trim().toLowerCase()===name);
  if(rows.length!==1) throw new AccessError(`A unique ${name} status is required. Ask the database owner to review Statuses. Nothing was changed.`,409);
  return rows[0].status_id;
}
function createVolunteerService(store=createSqlWriteStore(undefined,{capability:'volunteer'})) {
  const run=(context,work)=>store.transaction(async(tx)=>work(tx,await assertVolunteer(tx,context)));
  return {
    ...createProfileOperations(run),
    async offerService(context,body) {
      const data=serviceOffering(body);
      return run(context,async(tx,actor)=>{
        const memberships=actor.memberships.filter((m)=>m.library_id===data.library_id);
        if(!memberships.length)throw new AccessError('You are not registered at this library.');
        if(memberships.length!==1)throw new AccessError('Multiple registrations at this library require review before offering a service.',409);
        if((await tx.select('Service_categories',{category_id:data.category_id})).length!==1)throw new AccessError('Choose an existing service category.',400);
        const pendingId=resolveStatus(await tx.select('Statuses'),'pending');
        const membership=memberships[0];
        const values={service_name:data.service_name,description:data.description,category_id:data.category_id,time_credit:data.time_credit,note:data.note};
        // A serialized identical-offering check also protects browser retries without a new DB table.
        if((await tx.select('Services',{vlid:membership.vlid})).some((s)=>Object.entries(values).every(([key,value])=>(s[key]??null)===value))) throw new AccessError('An identical service already exists in your services at this library. View it in Manage My Services.',409);
        const id=await tx.offerService(context.personId,membership.vlid,{...values,status_id:pendingId,created_at:new Date().toISOString().slice(0,10)});
        return {id,message:'Service offered. It is Pending Librarian review.'};
      });
    },
    async decideRequest(context,requestId,decision,body) {
      fields(body===undefined?{}:body,[]);
      if(!['approve','reject'].includes(decision))throw new AccessError('Invalid request decision.',400);
      return run(context,async(tx,actor)=>{
        const requests=await tx.select('Service_requests',{request_id:requestId});
        if(requests.length!==1)notFound();
        const request=requests[0],services=await tx.select('Services',{service_id:request.service_id});
        if(services.length!==1)notFound();
        const service=services[0],memberships=actor.memberships.filter((m)=>m.vlid===service.vlid && (!context.libraryId || m.library_id===context.libraryId));
        if(memberships.length!==1)notFound();
        const libraryId=memberships[0].library_id;
        const users=await tx.select('Library_users',{luid:request.luid});
        if(users.length!==1)notFound();
        const requester=await tx.select('Persons',{person_id:users[0].person_id});
        const registrations=await tx.select('Libraryusers_libraries',{luid:request.luid,library_id:libraryId});
        if(requester.length!==1 || requester[0].role!=='Library User' || registrations.length!==1)throw new AccessError('The requester must have one valid Library User membership at the service library. No decision was saved.',409);
        const statuses=await tx.select('Statuses'),pendingId=resolveStatus(statuses,'pending'),approvedId=resolveStatus(statuses,'approved');
        const targetName=decision==='approve'?'approved':'rejected',targetId=resolveStatus(statuses,targetName);
        if(service.status_id!==approvedId)throw new AccessError('Requests can only be decided for an approved service.',409);
        if(request.status_id!==pendingId)throw new AccessError('Only pending requests can be approved or rejected. Refresh to see the latest decision.',409);
        await tx.decideRequest(requestId,context.personId,libraryId,pendingId,approvedId,targetId);
        return {id:requestId,message:`Request ${targetName}. No time credits were transferred.`};
      });
    },
  };
}
module.exports={createVolunteerService,assertVolunteer,resolveStatus};
