// Admin HTTP routes. This role manages the assigned library, not all users
// globally. The service layer repeats the relevant checks inside SQL writes.
const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { renewPasswordSession } = require('../auth/renew-password-session');
const { createAdminService } = require('./service');
const { REFERENCES, fields } = require('./validation');
const { AccessError, validId, authorizeLibrary } = require('../auth/authorization');
const { requireRole } = require('../middleware/access');
const { createAdminRepository } = require('./repository');

// Readable resource allowlist; unexpected API paths remain unavailable.
const RESOURCES = new Set(['users','cities','locations','categories','services','requests','sessions','balances','transactions']);
const ROLES = ['Library User','Volunteer','Operator'];
function text(value, name, maximum = 100) {
  if (value === undefined) return '';
  if (typeof value !== 'string' || value.length > maximum) throw new AccessError(`Invalid ${name}.`, 400);
  return value.trim();
}
function integer(value, fallback, maximum) {
  if (value === undefined) return fallback;
  const result = validId(value);
  if (!result || result > maximum) throw new AccessError('Invalid pagination or filter value.', 400);
  return result;
}
// Accept only known pagination and filtering fields for each resource.
function listOptions(resource, query) {
  const result = { search: text(query.search, 'search'), page: integer(query.page, 1, 100000), pageSize: integer(query.pageSize, 20, 100) };
  if (query.role !== undefined) {
    result.role = text(query.role, 'role', 30);
    if (!['users','balances'].includes(resource) || !ROLES.includes(result.role)) throw new AccessError('Invalid role filter.', 400);
  }
  if (query.status !== undefined) {
    result.status = text(query.status, 'status', 100);
    if (!['services','requests','sessions','transactions'].includes(resource)) throw new AccessError('Invalid status filter.', 400);
  }
  if (query.cityId !== undefined) {
    if (resource !== 'locations') throw new AccessError('Invalid city filter.', 400);
    result.cityId = integer(query.cityId, null, 2147483647);
  }
  for(const key of ['dateFrom','dateTo'])if(query[key]!==undefined){
    if(resource!=='sessions')throw new AccessError('Date filters apply only to sessions.',400);
    result[key]=text(query[key],key,10);
  }
  return result;
}
// Protect CSV consumers from formula injection and quote CSV values safely.
function csvCell(value) {
  let string = value == null ? '' : String(value);
  if (/^[\s\u0000-\u001f]*[=+\-@]/.test(string) || /^[\t\r\n]/.test(string)) string = `'${string}`;
  return `"${string.replace(/"/g, '""')}"`;
}
function reportCsv(report) {
  const rows = [['report','group','value','memberships','transactions']];
  for (const [key, records] of Object.entries(report)) {
    if (!Array.isArray(records)) continue;
    for (const record of records) rows.push([key, key === 'usersByRole' && record.label === 'Operator' ? 'Librarian' : record.label, record.value, record.memberships, record.transactions]);
  }
  if (!report.sessionAvailability.available) rows.push(['sessionsByStatus','Unavailable: ' + report.sessionAvailability.reason]);
  return '\uFEFF' + rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
// Mount under /api/admin with authenticated Admin identity.
function createAdminRouter(repository = createAdminRepository(), service = createAdminService(), sessionSecret) {
  const router = express.Router();
  router.use(requireRole('Admin'));
  router.use((req, _res, next) => {
    req.adminLibraryId = req.identity.libraries[0].library_id;
    if (req.query.libraryId !== undefined) authorizeLibrary(req.identity, req.query.libraryId);
    next();
  });
  const context = (req) => ({personId:req.identity.person_id,libraryId:req.adminLibraryId});
  const recordId = (value) => { const id=validId(value); if (!id) throw new AccessError('Invalid record ID.',400); return id; };
  // Membership management. Removal deletes only the local assignment after
  // checking balances and historical relationships, not the global person.
  router.post('/users', async (req, res) => {
    res.status(201).json(await service.createUser(context(req), req.body));
  });
  router.post('/users/register',rateLimit({windowMs:15*60*1000,limit:20,standardHeaders:'draft-8',legacyHeaders:false,
    message:{error:'Too many registration attempts. Try again later.'}}),async(req,res)=>res.status(201).json(await service.registerExisting(context(req),req.body)));
  router.put('/users/:id',async(req,res)=>res.json(await service.updateUser(context(req),recordId(req.params.id),req.body)));
  router.delete('/users/:id',async(req,res)=>{fields(req.body || {},[]);res.json(await service.removeUser(context(req),recordId(req.params.id)));});
  // Library details and own profile settings.
  router.put('/library', async (req, res) => {
    res.json(await service.updateLibrary(context(req), req.body));
  });
  router.put('/profile',async(req,res)=>res.json(await service.updateProfile(context(req),req.body)));
  router.post('/profile/password',rateLimit({windowMs:15*60*1000,limit:5,standardHeaders:'draft-8',legacyHeaders:false,
    message:{error:'Too many password attempts. Try again later.'}}),async(req,res)=>{
    const personId=req.identity.person_id;
    const {hash}=await service.changePassword(context(req),req.body);
    await renewPasswordSession(req,res,hash,personId,sessionSecret);
  });
  // Shared reference data such as cities, locations and categories.
  for (const resource of Object.keys(REFERENCES)) {
    router.post('/'+resource,async(req,res)=>res.status(201).json(await service.saveReference(context(req),resource,null,req.body)));
    router.put('/'+resource+'/:id',async(req,res)=>res.json(await service.saveReference(context(req),resource,recordId(req.params.id),req.body)));
    router.delete('/'+resource+'/:id',async(req,res)=>{fields(req.body || {},[]);res.json(await service.removeReference(context(req),resource,recordId(req.params.id)));});
  }
  // Overview, reports and scoped read-only collections.
  router.get('/dashboard', async (req, res) => {
    res.json(await repository.dashboard(
      req.adminLibraryId,
      { ...context(req), role: 'Admin' }
    ));
  });
  router.get('/library', async (req, res) => res.json(await repository.library(req.adminLibraryId)));
  router.get('/profile', async (req, res) => res.json(await repository.profile(req.identity.person_id)));
  router.get('/reports', async (req, res) => res.json(await repository.reports(req.adminLibraryId,{...context(req),role:'Admin'})));
  router.get('/reports.csv', async (req, res) => {
    const report = await repository.reports(req.adminLibraryId,{...context(req),role:'Admin'});
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="library-reports.csv"' }).send(reportCsv(report));
  });
  router.get('/:resource', async (req, res, next) => {
    if (!RESOURCES.has(req.params.resource)) return next();
    const resource=req.params.resource,options=listOptions(resource,req.query);
    res.json(await (resource==='sessions' && repository.sessionList ? repository.sessionList({...context(req),role:'Admin'},options) : repository.list(resource,req.adminLibraryId,options)));
  });
  router.get('/:resource/:id', async (req, res, next) => {
    if (!RESOURCES.has(req.params.resource) || req.params.resource === 'balances') return next();
    const id = validId(req.params.id);
    if (!id) throw new AccessError('Invalid record ID.', 400);
    const options={page:1,pageSize:1,id};
    const result = await (req.params.resource==='sessions' && repository.sessionList ? repository.sessionList({...context(req),role:'Admin'},options) : repository.list(req.params.resource,req.adminLibraryId,options));
    if (!result.available) throw new AccessError(result.reason, 409);
    if (!result.rows.length) throw new AccessError('Record not found in your permitted scope.', 404);
    res.json({ record: result.rows[0], scope: result.scope });
  });
  // Unknown endpoints and methods fail closed.
  router.use((req, res) => {
    if (!['GET','HEAD','OPTIONS'].includes(req.method)) return res.status(405).set('Allow', 'GET, HEAD').json({ error: 'This operation is not permitted for the Admin role. No data has changed.' });
    res.status(404).json({ error: 'Admin endpoint not found.' });
  });
  return router;
}
module.exports = { createAdminRouter, listOptions, csvCell, reportCsv };
