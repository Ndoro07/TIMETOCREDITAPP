const {activeMembership}=require('../database/stages');
const {AccessError}=require('../auth/authorization');
const {fields,id,text}=require('../admin/validation');
const {createSqlWriteStore}=require('../admin/write-store');
const {createProfileOperations}=require('../auth/profile-service');
const {resolveStatus}=require('../auth/statuses');
const notFound=()=>{throw new AccessError('Approved service not found in your registered libraries.',404);};
async function assertLibraryUser(tx,context) {
  const people=await tx.select('Persons',{person_id:context.personId}),users=await tx.select('Library_users',{person_id:context.personId});
  const otherRoles=[];
  for(const table of ['Itadmins','Operators','Volunteers'])otherRoles.push(...await tx.select(table,{person_id:context.personId}));
  if(people.length!==1 || people[0].role!=='Library User' || users.length!==1 || otherRoles.length)throw new AccessError('Your Library User role assignment changed. Please sign in again.');
  const memberships=await tx.select('Libraryusers_libraries',{luid:users[0].luid}),valid=[];
  for(const membership of memberships)if(activeMembership(membership,tx.stage) && (await tx.select('Libraries',{library_id:membership.library_id})).length===1)valid.push(membership);
  if(!valid.length || (context.libraryId && !valid.some((m)=>m.library_id===context.libraryId)))throw new AccessError('You do not have a valid membership at this library.');
  return {luid:users[0].luid,memberships:valid};
}
function createLibraryUserService(store=createSqlWriteStore(undefined,{capability:'library-user'})) {
  const run=(context,work)=>store.transaction(async(tx)=>work(tx,await assertLibraryUser(tx,context)));
  return {
    ...createProfileOperations(run),
    async requestService(context,body) {
      fields(body,['service_id','request_reason']);
      const serviceId=id(body.service_id),reason=text(body,'request_reason',155);
      return run(context,async(tx,actor)=>{
        const services=await tx.select('Services',{service_id:serviceId});if(services.length!==1)notFound();
        const service=services[0],offeredAt=await tx.select('Volunteers_libraries',{vlid:service.vlid});
        if(offeredAt.length!==1 || !activeMembership(offeredAt[0],tx.stage))notFound();
        const libraryId=offeredAt[0].library_id;
        if(context.libraryId && libraryId!==context.libraryId)notFound();
        const memberships=actor.memberships.filter((m)=>m.library_id===libraryId);
        if(!memberships.length)notFound();
        if(memberships.length!==1)throw new AccessError('Multiple registrations at this library require Admin review before requesting a service.',409);
        const volunteers=await tx.select('Volunteers',{volunteer_id:offeredAt[0].volunteer_id});if(volunteers.length!==1)notFound();
        const owner=await tx.select('Persons',{person_id:volunteers[0].person_id});if(owner.length!==1 || owner[0].role!=='Volunteer')notFound();
        const statuses=await tx.select('Statuses'),approvedId=resolveStatus(statuses,'approved'),pendingId=resolveStatus(statuses,'pending');
        if(service.status_id!==approvedId)notFound();
        const existing=await tx.select('Service_requests',{service_id:serviceId,luid:actor.luid});
        if(existing.some((r)=>[pendingId,approvedId].includes(r.status_id)))throw new AccessError('You already have a Pending or Approved request for this service. View it in My Service Requests.',409);
        if(existing.length){
          const rejectedId=resolveStatus(statuses,'rejected');
          if(existing.some((r)=>r.status_id!==rejectedId))throw new AccessError('An existing request has an unreviewed status. Ask your library Admin before requesting this service again.',409);
        }
        const requestId=await tx.createServiceRequest(context.personId,serviceId,memberships[0].llid,{
          request_reason:reason,request_date:new Date().toISOString().slice(0,10),pendingStatusId:pendingId,approvedStatusId:approvedId,
        });
        return {id:requestId,library_id:libraryId,message:'Service requested. Your request is Awaiting Response from Volunteer (status 3). No time credits were deducted.'};
      });
    },
  };
}
module.exports={createLibraryUserService,assertLibraryUser};
