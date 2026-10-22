const express = require('express');
const { AccessError, validId, authorizeLibrary } = require('../auth/authorization');
const { requireRole } = require('../middleware/access');
const { createAdminRepository } = require('./repository');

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
  return result;
}
function csvCell(value) {
  let string = value == null ? '' : String(value);
  if (/^[\s\u0000-\u001f]*[=+\-@]/.test(string) || /^[\t\r\n]/.test(string)) string = `'${string}`;
  return `"${string.replace(/"/g, '""')}"`;
}
function reportCsv(report) {
  const rows = [['report','group','value','memberships','transactions']];
  for (const [key, records] of Object.entries(report)) {
    if (!Array.isArray(records)) continue;
    for (const record of records) rows.push([key, record.label, record.value, record.memberships, record.transactions]);
  }
  if (!report.sessionAvailability.available) rows.push(['sessionsByStatus','Unavailable: ' + report.sessionAvailability.reason]);
  return '\uFEFF' + rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
function createAdminRouter(repository = createAdminRepository()) {
  const router = express.Router();
  router.use(requireRole('Admin'));
  router.use((req, _res, next) => {
    req.adminLibraryId = req.identity.libraries[0].library_id;
    if (req.query.libraryId !== undefined) authorizeLibrary(req.identity, req.query.libraryId);
    next();
  });
  router.get('/dashboard', async (req, res) => res.json(await repository.dashboard(req.adminLibraryId)));
  router.get('/library', async (req, res) => res.json(await repository.library(req.adminLibraryId)));
  router.get('/profile', async (req, res) => res.json(await repository.profile(req.identity.person_id)));
  router.get('/reports', async (req, res) => res.json(await repository.reports(req.adminLibraryId)));
  router.get('/reports.csv', async (req, res) => {
    const report = await repository.reports(req.adminLibraryId);
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="library-reports.csv"' }).send(reportCsv(report));
  });
  router.get('/:resource', async (req, res, next) => {
    if (!RESOURCES.has(req.params.resource)) return next();
    res.json(await repository.list(req.params.resource, req.adminLibraryId, listOptions(req.params.resource, req.query)));
  });
  router.get('/:resource/:id', async (req, res, next) => {
    if (!RESOURCES.has(req.params.resource) || req.params.resource === 'balances') return next();
    const id = validId(req.params.id);
    if (!id) throw new AccessError('Invalid record ID.', 400);
    const result = await repository.list(req.params.resource, req.adminLibraryId, { page: 1, pageSize: 1, id });
    if (!result.available) throw new AccessError(result.reason, 409);
    if (!result.rows.length) throw new AccessError('Record not found in your permitted scope.', 404);
    res.json({ record: result.rows[0], scope: result.scope });
  });
  router.use((req, res) => {
    if (!['GET','HEAD','OPTIONS'].includes(req.method)) return res.status(405).set('Allow', 'GET, HEAD').json({ error: 'Admin writes are not implemented: actual keys, identity properties and constraints must be reviewed first. No data has changed.' });
    res.status(404).json({ error: 'Admin endpoint not found.' });
  });
  return router;
}
module.exports = { createAdminRouter, listOptions, csvCell, reportCsv };
