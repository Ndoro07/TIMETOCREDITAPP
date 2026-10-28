const express=require('express');
const {rateLimit}=require('express-rate-limit');
const {requireRole}=require('../middleware/access');
const {AccessError,authorizeLibrary,validId}=require('../auth/authorization');
const {renewPasswordSession}=require('../auth/renew-password-session');
const {listOptions,reportCsv}=require('../admin/routes');
const {createOperatorRepository}=require('./repository');
const {createOperatorService}=require('./service');
const RESOURCES=new Set(['services','requests','members','volunteers','sessions','locations','transactions']);
function createOperatorRouter(repository=createOperatorRepository(),service=createOperatorService(),sessionSecret) {
  const router=express.Router();
  router.use(requireRole('Operator'));
  router.use((req,_res,next)=>{
    req.librarianLibraryId=req.identity.libraries[0].library_id;
    if(req.query.libraryId!==undefined)authorizeLibrary(req.identity,req.query.libraryId);
    next();
  });
  const context=(req)=>({personId:req.identity.person_id,libraryId:req.librarianLibraryId});
  const recordId=(value)=>{const id=validId(value);if(!id)throw new AccessError('Invalid record ID.',400);return id;};
  router.put('/profile',async(req,res)=>res.json(await service.updateProfile(context(req),req.body)));
  router.post('/profile/password',rateLimit({windowMs:15*60*1000,limit:5,standardHeaders:'draft-8',legacyHeaders:false,message:{error:'Too many password attempts. Try again later.'}}),async(req,res)=>{
    const personId=req.identity.person_id;
    const {hash}=await service.changePassword(context(req),req.body);
    await renewPasswordSession(req,res,hash,personId,sessionSecret);
  });
  for(const decision of ['approve','reject']) router.post('/services/:id/'+decision,async(req,res)=>res.json(await service.decideService(context(req),recordId(req.params.id),decision,req.body)));
  router.get('/dashboard',async(req,res)=>res.json(await repository.dashboard(req.librarianLibraryId,{...context(req),role:'Operator'})));
  router.get('/profile',async(req,res)=>res.json(await repository.profile(req.identity.person_id)));
  router.get('/reports',async(req,res)=>res.json(await repository.reports(req.librarianLibraryId,{...context(req),role:'Operator'})));
  router.get('/reports.csv',async(req,res)=>res.type('text/csv; charset=utf-8').attachment('librarian-reports.csv').send(reportCsv(await repository.reports(req.librarianLibraryId,{...context(req),role:'Operator'}))));
  router.get('/:resource',async(req,res,next)=>{
    if(!RESOURCES.has(req.params.resource))return next();
    if(Object.keys(req.query).some((key)=>!['libraryId','search','page','pageSize','status','dateFrom','dateTo'].includes(key)))throw new AccessError('Unknown list filter.',400);
    const options=listOptions(req.params.resource,req.query);
    res.json(await (req.params.resource==='sessions' && repository.sessionList ? repository.sessionList({...context(req),role:'Operator'},options) : repository.list(req.params.resource,req.librarianLibraryId,options)));
  });
  router.get('/:resource/:id',async(req,res,next)=>{
    if(!RESOURCES.has(req.params.resource))return next();
    const options={id:recordId(req.params.id),page:1,pageSize:1};
    const result=await (req.params.resource==='sessions' && repository.sessionList ? repository.sessionList({...context(req),role:'Operator'},options) : repository.list(req.params.resource,req.librarianLibraryId,options));
    if(!result.available)throw new AccessError(result.reason,409);
    if(!result.rows.length)throw new AccessError('Record not found at your library.',404);
    res.json({record:result.rows[0],scope:result.scope});
  });
  router.use((req,res)=>res.status(['GET','HEAD','OPTIONS'].includes(req.method)?404:405).json({error:'This operation is not permitted for the Librarian role.'}));
  return router;
}
module.exports={createOperatorRouter};
