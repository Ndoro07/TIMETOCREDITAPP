const {AccessError,validId}=require('../auth/authorization');
const {id}=require('../admin/validation');
const {WRITE_REASON}=require('./repository');
const phase7=require('../config/phase7');
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
// The default guarded adapter remains unavailable until separate approval.
// commit is also a dependency-injection seam for isolated fixtures.
// Its promise MUST resolve only after commit, never from inside an open transaction.
function createSessionCreationService({commit,capabilities=phase7}={}) {
  if(commit!==undefined&&typeof commit!=='function')throw Error('Invalid session commit adapter');
  // Explicit classroom mode writes through the verified existing participant schema.
  // It is OFF by default and never changes the advanced Phase 7/credit gates.
  const existingSchemaMode=commit===undefined&&process.env.SESSION_CREATION_MODE==='existing-schema';
  if(existingSchemaMode){
    commit=require('./existing-schema-writer').createExistingSchemaWriter().commit;
  }
  if(commit===undefined){
    const adapter=require('./sql-adapter').createSqlSessionAdapter({capabilities});
    if(adapter.available)commit=adapter.commit;
  }
  const available=(existingSchemaMode||capabilities.sessions===true)&&typeof commit==='function';
  return Object.freeze({available,
    async create(context,body,operationKey){
      if(!available)throw new AccessError(WRITE_REASON,405);
      if(context.role!=='Volunteer'||!validId(context.personId))throw new AccessError('Volunteer authentication required.',403);
      if(typeof operationKey!=='string'||!UUID.test(operationKey))throw new AccessError('A valid Idempotency-Key UUID is required.',400);
      const libraryId=id(body?.library_id);
      if(context.libraryId!=null&&context.libraryId!==libraryId)throw new AccessError('Access denied for this library.',403);
      const result=await commit({...context,libraryId},body,operationKey.toLowerCase());
      if(!result||result.created===result.replayed||typeof result.created!=='boolean'||typeof result.replayed!=='boolean'
        ||!validId(result.session?.session_id)||!Number.isInteger(result.linked_requests)||result.linked_requests<1||result.linked_requests>100)throw Error('Invalid committed session result');
      const columns=['session_id','session_title','session_date','start_time','end_time','platform','join_link','note','status_id'];
      const session=Object.fromEntries(columns.filter(k=>Object.hasOwn(result.session,k)).map(k=>[k,result.session[k]]));
      return {saved:true,replayed:result.replayed,session,linked_requests:result.linked_requests,
        message:result.replayed?'This scheduling operation was already saved. The existing session is shown.':'Session created for all selected requests. No attendance or credits were recorded.'};
    },
  });
}
module.exports={createSessionCreationService};
