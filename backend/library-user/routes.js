'use strict';

// Library User HTTP routes.
//
// Every route below runs behind requireRole('Library User') and the shared
// authenticated API middleware from backend/app.js. The libraryId query
// parameter may only select a library in the signed-in user's membership.
const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { requireRole } = require('../middleware/access');
const { AccessError, authorizeLibrary, validId } = require('../auth/authorization');
const { renewPasswordSession } = require('../auth/renew-password-session');
const { listOptions } = require('../admin/routes');
const { createLibraryUserRepository } = require('./repository');
const { createLibraryUserService } = require('./service');

const RESOURCES = new Set([
  'services', 'requests', 'credits', 'sessions', 'joined-sessions',
  'transactions', 'categories', 'locations'
]);

function createLibraryUserRouter(
  repository = createLibraryUserRepository(),
  service = createLibraryUserService(),
  sessionSecret
) {
  const router = express.Router();
  router.use(requireRole('Library User'));

  // Keep the selected library inside the member's authorized memberships.
  // The repository still checks every requested record against that scope.
  router.use((req, _res, next) => {
    req.memberLibraryId = req.query.libraryId === undefined
      ? null
      : authorizeLibrary(req.identity, req.query.libraryId);
    next();
  });

  const context = req => ({
    personId: req.identity.person_id,
    libraryId: req.memberLibraryId
  });

  const recordId = value => {
    const id = validId(value);
    if (!id) {
      throw new AccessError('Invalid record ID.', 400);
    }
    return id;
  };

  // 1. Join a verified session. Redirect only after checking the current
  // library, approved request, session status and server-side join window.
  // Opening the meeting URL is NOT proof of attendance.
  router.get('/sessions/:id/join', async (req, res) => {
    if (Object.keys(req.query).some(key => key !== 'libraryId')) {
      throw new AccessError('Unknown session filter.', 400);
    }
    if (!repository.sessionList) {
      throw new AccessError('Session joining is unavailable.', 409);
    }

    const result = await repository.sessionList(
      { ...context(req), role: 'Library User' },
      { id: recordId(req.params.id), page: 1, pageSize: 1 }
    );
    const record = result.rows[0];

    if (!record) {
      throw new AccessError('Session not found in your registered libraries.', 404);
    }
    if (!record.join_available || !record.meeting_link) {
      throw new AccessError('This session is not eligible to join now.', 409);
    }

    res.redirect(302, record.meeting_link);
  });

  // 2. Requests and profile updates. Permission/ownership checks occur in
  // the service layer, and write operations use protected SQL transactions.
  router.post('/requests', async (req, res) => {
    res.status(201).json(await service.requestService(context(req), req.body));
  });

  router.put('/profile', async (req, res) => {
    res.json(await service.updateProfile(context(req), req.body));
  });

  router.post(
    '/profile/password',
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 5,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      message: { error: 'Too many password attempts. Try again later.' }
    }),
    async (req, res) => {
      const personId = req.identity.person_id;
      const { hash } = await service.changePassword(context(req), req.body);
      await renewPasswordSession(req, res, hash, personId, sessionSecret);
    }
  );

  // 3. Read-only profile and dashboard for the signed-in member.
  router.get('/profile', async (req, res) => {
    res.json(await repository.profile(req.identity.person_id));
  });

  router.get('/dashboard', async (req, res) => {
    res.json(await repository.dashboard(
      req.identity.person_id,
      req.memberLibraryId
    ));
  });

  // 4. Collection listing. Validate filters before delegating to a
  // library-scoped repository. Sessions use the verified session repository.
  router.get('/:resource', async (req, res, next) => {
    const resource = req.params.resource;
    if (!RESOURCES.has(resource)) return next();

    const allowedFilters = [
      'libraryId', 'search', 'page', 'pageSize', 'status',
      'categoryId', 'dateFrom', 'dateTo'
    ];
    if (Object.keys(req.query).some(key => !allowedFilters.includes(key))) {
      throw new AccessError('Unknown list filter.', 400);
    }
    if (
      req.query.status !== undefined &&
      !['requests', 'sessions'].includes(resource)
    ) {
      throw new AccessError(
        'Status filters are available only for your service requests and sessions.',
        400
      );
    }

    const options = listOptions(resource, req.query);
    if (req.query.categoryId !== undefined) {
      if (resource !== 'services') {
        throw new AccessError('Category filters apply only to services.', 400);
      }
      options.categoryId = recordId(req.query.categoryId);
    }

    const result = resource === 'sessions' && repository.sessionList
      ? await repository.sessionList(
          { ...context(req), role: 'Library User' },
          options
        )
      : await repository.list(
          resource, req.identity.person_id, req.memberLibraryId, options
        );
    res.json(result);
  });

  // 5. Single-record details. A matching ID is never sufficient:
  // the repository must also enforce the member's library scope.
  router.get('/:resource/:id', async (req, res, next) => {
    const resource = req.params.resource;
    if (!RESOURCES.has(resource)) return next();

    const options = { id: recordId(req.params.id), page: 1, pageSize: 1 };
    const result = resource === 'sessions' && repository.sessionList
      ? await repository.sessionList(
          { ...context(req), role: 'Library User' },
          options
        )
      : await repository.list(
          resource, req.identity.person_id, req.memberLibraryId, options
        );

    if (!result.available) {
      throw new AccessError(result.reason, 409);
    }
    if (!result.rows.length) {
      throw new AccessError('Record not found in your registered libraries.', 404);
    }
    res.json({ record: result.rows[0], scope: result.scope });
  });

  // Unrecognized paths fail closed; this role cannot gain generic writes.
  router.use((req, res) => res.status(
    ['GET', 'HEAD', 'OPTIONS'].includes(req.method) ? 404 : 405
  ).json({ error: 'This operation is not permitted for the Library User role.' }));

  return router;
}

module.exports = { createLibraryUserRouter };
